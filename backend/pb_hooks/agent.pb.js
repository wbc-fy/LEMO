/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 批C（2026-12-01）：小乐额度账本终端路由。
 *
 * POST /api/lemo/agent/usage {action:"consume"} → 事务内原子 upsert 自增 + 双闸：
 *   - 个人日上限 LEMO_AI_DAILY_LIMIT（默认 20）：自增后回读 > 上限 → throw 回滚（不消耗）；
 *   - 全局日上限 LEMO_AI_GLOBAL_DAILY_LIMIT（默认 100）：SUM 当日 > 上限 → throw 回滚；
 *   - UNIQUE(ownerId,date) 支撑 ON CONFLICT upsert；SQLite 写锁串行化并发（红线11①：
 *     禁 getInt()+1→save；counters.pb.js 同款事务原子 SQL 教义）。
 * POST {action:"tokens", input, output} → 原子累加 tokenUsage（观测用，行不存在即忽略）。
 *
 * 终端路由（return e.json）无需 e.next()——四铁律④只约束 record 钩子链。
 * 身份 = e.auth（Next 持用户 Bearer 调本路由）；无登录 401。超管不豁免额度闸。
 * 改本文件必须重启 serve 才生效（铁律①）。
 */
routerAdd("POST", "/api/lemo/agent/usage", (e) => {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    const info = e.requestInfo();
    const body = info && info.body ? info.body : {};
    const action = String(body.action || "");
    const uid = String(e.auth.id);
    /* 日额度按北京时间切日（服务器 UTC，中国无夏令时，+8 固定） */
    const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    /* PB datetime 形如 "2026-12-01 16:00:00.000Z"（空格 + Z），别丢 Z */
    const now = new Date().toISOString().replace("T", " ");
    const perCap = parseInt($os.getenv("LEMO_AI_DAILY_LIMIT") || "20", 10) || 20;
    const globalCap = parseInt($os.getenv("LEMO_AI_GLOBAL_DAILY_LIMIT") || "100", 10) || 100;
    // 管理员无限额度；其他用户可被管理员经 agent_quotas 覆盖（dailyLimit=0 亦=无限）
    const isAdmin = e.auth.getBool("isAdmin");
    let limit = perCap;
    let unlimited = isAdmin;
    if (!isAdmin) {
      try {
        const ov = e.app.findFirstRecordByFilter("agent_quotas", "ownerId = {:u}", { u: uid });
        if (ov) {
          const dl = ov.getInt("dailyLimit");
          /* 0 = 显式无限（后台手建空行也是 0，属已知口径）；正数=覆盖，负数=回落默认 */
          if (dl === 0) unlimited = true;
          else if (dl > 0) limit = dl;
        }
      } catch (err) { /* 无覆盖行 = 用默认 perCap */ }
    }

    if (action === "consume") {
      let remaining = 0;
      e.app.runInTransaction((tx) => {
        tx.db().newQuery(
          "INSERT INTO agent_usage_daily (id, ownerId, date, requestCount, tokenUsage, created, updated) " +
          "VALUES ({:id}, {:u}, {:d}, 1, 0, {:now}, {:now}) " +
          "ON CONFLICT(ownerId, date) DO UPDATE SET requestCount = requestCount + 1, updated = {:now}"
        ).bind({ id: $security.randomString(15), u: uid, d: day, now: now }).execute();
        const row = tx.findFirstRecordByFilter("agent_usage_daily", "ownerId = {:u} && date = {:d}", { u: uid, d: day });
        const count = row.getInt("requestCount");
        if (!unlimited && count > limit) throw new BadRequestError("今日提问额度已用完，明天再来找小乐");
        if (!isAdmin) {
          const dayRows = tx.findRecordsByFilter("agent_usage_daily", "date = {:d}", "", 1000, 0, { d: day });
          let total = 0;
          for (let i = 0; i < dayRows.length; i++) total += dayRows[i].getInt("requestCount");
          if (total > globalCap) throw new BadRequestError("今日全站额度已用完，明天再来");
        }
        remaining = unlimited ? -1 : limit - count;
      });
      return e.json(200, { ok: true, remaining: remaining });
    }

    if (action === "tokens") {
      const n = Math.max(0, (parseInt(body.input, 10) || 0) + (parseInt(body.output, 10) || 0));
      e.app.db().newQuery(
        "UPDATE agent_usage_daily SET tokenUsage = COALESCE(tokenUsage, 0) + {:n}, updated = {:now} " +
        "WHERE ownerId = {:u} AND date = {:d}"
      ).bind({ n: n, u: uid, d: day, now: now }).execute();
      return e.json(200, { ok: true });
    }

    return e.json(400, { ok: false, error: "未知 action" });
  } catch (err) {
    if (err instanceof BadRequestError) return e.json(400, { ok: false, error: String(err.message || err) });
    /* 不把内部错误文本回给客户端；服务端日志留痕 */
    console.log("[agent] usage route error: " + String(err && err.message ? err.message : err));
    return e.json(500, { ok: false, error: "额度服务异常" });
  }
});