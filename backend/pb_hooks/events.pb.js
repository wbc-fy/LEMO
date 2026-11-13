/**
 * ============================================================
 * 乐模 LEMO —— 改件事件计数路由（M1-h，D2 口径的执行面）
 *   POST /api/lemo/mod-events   {partId, kind: jump|download, link?}
 *   cron mod_event_seen_clean   每日 03:23 清 2 天前去重账本
 * ============================================================
 * 职责：把"跳转/下载"按 D2 口径记成 人次+次数 两列。
 *   - 去重身份在**钩子侧**算（realIP + UA + link + kind + 日 + 盐 的 sha256 截断）：
 *     客户端传什么都影响不到人次口径；原始 IP/UA 不落库，只落加盐哈希。
 *     盐 = LEMO_EVENT_SALT（compose 透传）；缺省退固定串并日志提醒——隐私降级但功能不坏。
 *   - 范式照 counters.pb.js 的 post_views：去重行 UNIQUE 冲突 = 同人同日重复 →
 *     只加 total；聚合自增走 SQL COALESCE+1（P0-3：读-改-写丢并发首访）。
 *   - 未发布改件的数只许作者自己试计（他人 404，与读规则同口径）。
 *   - authorId 从 mod_parts 现查现盖（冗余进两表供 listRule 权限隔离，客户端传无效）。
 *
 * 事件占用（铁律②）：routerAdd 路径 /api/lemo/mod-events 全仓唯一（counters=/api/lemo/
 *   posts/view、messages=/api/lemo/messages/*）；cronAdd 名 mod_event_seen_clean 与
 *   post_views_cleanup(17 3)/removed_posts_purge(41 3) 错开在 23 3。
 * 终端路由 handler（return e.json）无需 e.next()——铁律④只约束 record 钩子链；
 *   cron handler 无事件无链（counters.pb.js:94 同款）。
 * JSVM 依据 types.d.ts：routerAdd / e.realIP() / e.requestInfo().headers /
 *   $security.sha256 / $os.getenv / runInTransaction / db().newQuery。
 */
routerAdd("POST", "/api/lemo/mod-events", (e) => {
  try {
    let body = {};
    try {
      body = e.requestInfo().body || {};
    } catch (err) { /* 解析失败按缺参处理 */ }
    const partId = String(body.partId || "");
    const kind = String(body.kind || "");
    const link = String(body.link || "");
    if (!partId) return e.json(400, { ok: false, error: "缺少 partId" });
    if (kind !== "jump" && kind !== "download" && kind !== "experience_open" && kind !== "experience") {
      return e.json(400, { ok: false, error: "事件种类只支持 jump/download/experience_open/experience" });
    }
    if (kind === "jump" && !link) return e.json(400, { ok: false, error: "jump 事件必须带 link" });

    let part = null;
    try {
      part = e.app.findRecordById("mod_parts", partId);
    } catch (err) {
      part = null;
    }
    if (!part) return e.json(404, { ok: false, error: "改件不存在" });
    if (part.getString("status") !== "published") {
      const authId = e.auth ? String(e.auth.id) : "";
      if (!authId || authId !== part.getString("authorId")) return e.json(404, { ok: false, error: "改件不存在" });
    }
    const authorId = part.getString("authorId");

    let ip = "unknown";
    try {
      ip = e.realIP();
    } catch (err) { /* realIP 异常兜底：宁可合并计数也不 500（counters 同款） */ }
    let ua = "";
    try {
      const hs = e.requestInfo().headers || {};
      ua = String(hs["user-agent"] || hs["User-Agent"] || "");
    } catch (err) { /* 取不到 UA 按空串并入哈希 */ }
    let salt = "";
    try {
      salt = $os.getenv("LEMO_EVENT_SALT") || "";
    } catch (err) { /* 环境读取失败退固定盐 */ }
    if (!salt) console.log("[events] LEMO_EVENT_SALT 未配置，dedupKey 退固定盐（隐私降级、功能不坏）");
    const day = new Date().toISOString().slice(0, 10);
    const dedup = String($security.sha256([ip, ua, link, kind, day, salt || "lemo-fixed-salt"].join("|"))).slice(0, 32);

    // 并发首写双插会撞 days 表唯一索引：整事务重试一次（第二次走已存在分支）
    let deduped = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      deduped = false;
      try {
        e.app.runInTransaction((tx) => {
          const seenCol = tx.findCollectionByNameOrId("mod_event_seen");
          let row = null;
          try {
            row = tx.findFirstRecordByFilter("mod_event_days", "partId={:p} && kind={:k} && dayKey={:d}", { p: partId, k: kind, d: day });
          } catch (err) {
            row = null;
          }
          if (!row) {
            const daysCol = tx.findCollectionByNameOrId("mod_event_days");
            tx.save(new Record(daysCol, { partId: partId, authorId: authorId, kind: kind, dayKey: day, persons: 0, total: 0 }));
            row = tx.findFirstRecordByFilter("mod_event_days", "partId={:p} && kind={:k} && dayKey={:d}", { p: partId, k: kind, d: day });
          }
          try {
            tx.save(new Record(seenCol, { partId: partId, kind: kind, dayKey: day, dedupKey: dedup }));
          } catch (err) {
            deduped = true; // UNIQUE(partId,kind,dayKey,dedupKey) 冲突 = 同人同链接当日重复
          }
          tx.db()
            .newQuery(
              "UPDATE `mod_event_days` SET `total` = COALESCE(`total`, 0) + 1" +
                (deduped ? "" : ", `persons` = COALESCE(`persons`, 0) + 1") +
                " WHERE `id` = {:id}"
            )
            .bind({ id: row.id })
            .execute();
        });
        break; // 事务成功即出循环
      } catch (err) {
        if (attempt === 1) throw err;
      }
    }

    let persons = 0;
    let total = 0;
    try {
      const fresh = e.app.findFirstRecordByFilter("mod_event_days", "partId={:p} && kind={:k} && dayKey={:d}", { p: partId, k: kind, d: day });
      persons = fresh.getInt("persons");
      total = fresh.getInt("total");
    } catch (err) { /* 回读失败给 0，前端不乐观展示（counters 教义） */ }
    return e.json(200, { ok: true, deduped: deduped, persons: persons, total: total });
  } catch (err) {
    console.log("[events] mod-events 路由异常: " + err);
    return e.json(500, { ok: false, error: String(err) });
  }
});

/* D3 量级公开口：玩家侧冷启动期藏数字、达阈值只显量级（10+/100+/1000+）。
   聚合表读规则是本人||超管，玩家侧要量级只能开这个只读口——**只出量级桶，不出真值**，
   阈值 10 是 D3 批准的默认（可推翻），改阈值只改这一处。 */
routerAdd("GET", "/api/lemo/mod-magnitude", (e) => {
  try {
    const partId = String((e.requestInfo().query || {}).partId || "");
    if (!partId) return e.json(400, { ok: false, error: "缺少 partId" });
    const out = {};
    const kinds = ["jump", "download"];
    for (let i = 0; i < kinds.length; i++) {
      let persons = 0;
      try {
        const rows = e.app.findRecordsByFilter("mod_event_days", "partId={:p} && kind={:k}", "", 500, 0, { p: partId, k: kinds[i] });
        for (let j = 0; j < rows.length; j++) persons += rows[j] ? rows[j].getInt("persons") : 0;
      } catch (err) { /* 表缺/查败 = 按 0 处理（冷启动期本就该藏） */ }
      out[kinds[i]] = persons >= 1000 ? "1000+" : persons >= 100 ? "100+" : persons >= 10 ? "10+" : "";
    }
    return e.json(200, { ok: true, magnitudes: out });
  } catch (err) {
    console.log("[events] mod-magnitude 路由异常: " + err);
    return e.json(500, { ok: false, error: String(err) });
  }
});

/* 每日 03:23 清 2 天前的去重账本——去重只需当日+昨日窗口（D2 的 24h），
   人次/次数在 days 表永久留，清 seen 不丢历史。limit 5000 有界，超了明天继续。 */
cronAdd("mod_event_seen_clean", "23 3 * * *", () => {
  try {
    const cutoff = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const rows = $app.findRecordsByFilter("mod_event_seen", "dayKey < {:c}", "", 5000, 0, { c: cutoff });
    let n = 0;
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i]) continue;
      try {
        $app.delete(rows[i]);
        n++;
      } catch (err) { /* 单行失败跳过，不中断整批 */ }
    }
    if (n > 0) console.log("[events] 清掉 " + cutoff + " 之前 mod_event_seen " + n + " 行");
  } catch (err) {
    console.log("[events] seen 清理失败: " + err);
  }
});
