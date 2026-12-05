/// <reference path="../pb_data/types.d.ts" />
/**
 * agent 批C（2026-12-01）：小乐额度账本终端路由。
 *
 * POST /api/lemo/agent/usage {action:"consume"} → 事务内原子 upsert 自增 + 双闸：
 *   - 个人日上限 LEMO_AI_DAILY_LIMIT（默认 20）：自增后回读 > 上限 → throw 回滚（不消耗）；
 *   - 全局日上限 LEMO_AI_GLOBAL_DAILY_LIMIT（默认 100）：同一张表 ownerId="_global"
 *     哨兵行自增后回读 > 上限 → throw 回滚；
 *   - UNIQUE(ownerId,date) 支撑 ON CONFLICT upsert；SQLite 写锁串行化并发（红线11①：
 *     禁 getInt()+1→save；counters.pb.js 同款事务原子 SQL 教义）。
 * POST {action:"tokens", input, output, status?, firstTokenMs?} → 原子累加 tokenUsage
 *   （个人行 + 全局哨兵行），并按 status 累加 errorCount / abortedCount 与 firstTokenMsSum
 *   （1797900000 新列；观测用，行不存在即忽略）。
 *   失败请求也要记账——正是要看到它消耗了多少 token、多久出首字。
 *
 * 2026-12-04：全局额度原来是 findRecordsByFilter 取当天前 1000 行再求和，用户破千后
 *   静默少算 —— 改为哨兵行原子自增。哨兵 ownerId 不是 PB 记录 id，users 的
 *   listRule（ownerId = @request.auth.id）天然看不到它。
 *
 * 终端路由（return e.json）无需 e.next()——四铁律④只约束 record 钩子链。
 * 身份 = e.auth（Next 持用户 Bearer 调本路由）；无登录 401。超管不豁免额度闸。
 *
 * V3.1.1 信任边界：浏览器持用户 token 直连 PB 也会带 e.auth，光看身份分不清
 *   "真模型请求"与"手工刷额度"。配了 LEMO_INTERNAL_SECRET 时额外要求
 *   X-Lemo-Internal-Key 与之一致（只有 web 服务端 env 里有）。
 *   未配置时**只有显式 LEMO_INTERNAL_ALLOW_OPEN=1（本地开关）才放行**，
 *   其余一律 503——生产漏配不能静默退回"谁都能刷"。
 *   ⚠️ 请求头读法（真实 PB 实测 2026-12-05）：`e.requestInfo().headers` 的键被规范化成
 *   **小写下划线**（`x_lemo_internal_key`），不是原始 `X-Lemo-Internal-Key`；
 *   优先走 `e.request.header.get("X-Lemo-Internal-Key")`，再兜下划线/连字符两种拼写。
 * 改本文件必须重启 serve 才生效（铁律①）。
 */
routerAdd("POST", "/api/lemo/agent/usage", (e) => {
  try {
    if (!e.auth || !e.auth.id) return e.json(401, { ok: false, error: "请先登录" });
    const info = e.requestInfo();
    /* 内部凭证：sha256 后等长比较（不泄露长度/前缀）；env 读不到时**失败即拒**——
       这是安全闸门，宁可 chat 降级也不能退回"任何登录用户都能刷额度"。 */
    try {
      const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
      if (!internal) {
        if ($os.getenv("LEMO_INTERNAL_ALLOW_OPEN") !== "1") {
          return e.json(503, { ok: false, error: "额度服务未配置内部凭证" });
        }
      } else {
        let got = "";
        try { got = String(e.request.header.get("X-Lemo-Internal-Key") || ""); } catch (err) { got = ""; }
        if (!got) {
          const hs = (info && info.headers) || {};
          got = String(
            hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
          );
        }
        if ($security.sha256(got) !== $security.sha256(internal)) {
          return e.json(401, { ok: false, error: "额度服务仅限内部调用" });
        }
      }
    } catch (err) {
      console.log("[agent] 内部凭证校验异常，拒绝: " + err);
      return e.json(503, { ok: false, error: "额度服务未配置内部凭证" });
    }
    const body = info && info.body ? info.body : {};
    const action = String(body.action || "");
    const uid = String(e.auth.id);
    /** 全局额度的哨兵行 ownerId：不是 PB 记录 id，用户按 row 权限读不到 */
    const GLOBAL_OWNER = "_global";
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
        /* 同一张表的哨兵行承担全局计数：原子自增后回读，不再扫全表求和。 */
        const bump = (owner) => {
          tx.db().newQuery(
            "INSERT INTO agent_usage_daily (id, ownerId, date, requestCount, tokenUsage, created, updated) " +
            "VALUES ({:id}, {:u}, {:d}, 1, 0, {:now}, {:now}) " +
            "ON CONFLICT(ownerId, date) DO UPDATE SET requestCount = requestCount + 1, updated = {:now}"
          ).bind({ id: $security.randomString(15), u: owner, d: day, now: now }).execute();
          const row = tx.findFirstRecordByFilter(
            "agent_usage_daily", "ownerId = {:u} && date = {:d}", { u: owner, d: day }
          );
          return row.getInt("requestCount");
        };
        const count = bump(uid);
        if (!unlimited && count > limit) throw new BadRequestError("今日提问额度已用完，明天再来找小乐");
        /* 管理员也计入全局消耗（口径与旧版 SUM 一致），只是不参与上限判定 */
        const total = bump(GLOBAL_OWNER);
        if (!isAdmin && total > globalCap) throw new BadRequestError("今日全站额度已用完，明天再来");
        remaining = unlimited ? -1 : limit - count;
      });
      return e.json(200, { ok: true, remaining: remaining });
    }

    if (action === "tokens") {
      const n = Math.max(0, (parseInt(body.input, 10) || 0) + (parseInt(body.output, 10) || 0));
      const status = String(body.status || "");
      /* 用 CASE 式累加而不是拼动态 SET：语句只有一条，两行各跑一次 */
      const isError = status === "error" ? 1 : 0;
      const isAborted = status === "aborted" ? 1 : 0;
      const firstTokenMs = Math.max(0, parseInt(body.firstTokenMs, 10) || 0);
      for (let i = 0; i < 2; i++) {
        const owner = i === 0 ? uid : GLOBAL_OWNER;
        e.app.db().newQuery(
          "UPDATE agent_usage_daily SET " +
          "tokenUsage = COALESCE(tokenUsage, 0) + {:n}, " +
          "errorCount = COALESCE(errorCount, 0) + {:err}, " +
          "abortedCount = COALESCE(abortedCount, 0) + {:abort}, " +
          "firstTokenMsSum = COALESCE(firstTokenMsSum, 0) + {:ftm}, " +
          "updated = {:now} " +
          "WHERE ownerId = {:u} AND date = {:d}"
        ).bind({ n: n, err: isError, abort: isAborted, ftm: firstTokenMs, u: owner, d: day, now: now }).execute();
      }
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