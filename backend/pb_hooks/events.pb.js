/**
 * ============================================================
 * 乐模 LEMO —— 改件事件计数路由（M1-h，D2 口径的执行面）
 *   POST /api/lemo/mod-events   {partId, kind: jump|download, link?}
 *   cron mod_event_seen_clean   每日 03:23（北京）清 2 天前去重账本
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

    if (e.auth?.id !== authorId) return e.json(200, { ok: true, deduped: deduped });
    let persons = 0;
    let total = 0;
    try {
      const fresh = e.app.findFirstRecordByFilter("mod_event_days", "partId={:p} && kind={:k} && dayKey={:d}", { p: partId, k: kind, d: day });
      if (fresh.getString("authorId") !== authorId) return e.json(200, { ok: true, deduped: deduped });
      persons = fresh.getInt("persons");
      total = fresh.getInt("total");
    } catch (err) { /* 回读失败给 0，前端不乐观展示（counters 教义） */ }
    return e.json(200, { ok: true, deduped: deduped, persons: persons, total: total });
  } catch (err) {
    console.log("[events] mod-events 路由异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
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
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});

/* ============================================================
 * B4（ROADMAP 批 3）：设计师统计服务端汇总。
 * 口径（11-23 定，标可推翻）：自然日 = **UTC**（dayKey 自 ISO 串切片，历史数据
 *   不劈裂）；persons = 当日去重人次，跨日求和 = **累计日人次**（看板须标注）；
 *   total = 总次数。范围按 dayKey 字符串闭区间（YYYY-MM-DD 字典序=时间序）。
 * 权限：本人恒只读自己；isAdmin/超管可代读他人（治理面）。规则层同口径双保险。
 * 诚实性：earliestDay = 该作者全局最早事件日（不受 range 限制），供看板标
 *   「统计自 X 起，更早未采集」——不把未采集的历史当零活跃。
 * 有界：单查询 limit 5000 行（作者× kinds × 日 量级远低于此；超了截断并在
 *   truncated 标出，看板提示口径受限）。
 * ============================================================ */
routerAdd("POST", "/api/lemo/mod-stats", (e) => {
  try {
    const auth = e.auth;
    if (!auth) return e.json(401, { ok: false, error: "需要登录" });
    const body = e.requestInfo().body || {};
    let authorId = auth.id;
    if (!auth.isSuperuser()) {
      let me = null;
      try { me = e.app.findRecordById("users", auth.id); } catch (err) { me = null; }
      const isAdmin = me ? me.getBool("isAdmin") : false;
      const want = String(body.authorId || "");
      if (want && want !== auth.id && !isAdmin) return e.json(403, { ok: false, error: "只能读自己的明细" });
      if (want && isAdmin) authorId = want;
    } else if (body.authorId) {
      authorId = String(body.authorId);
    }
    const from = String(body.from || "");
    const to = String(body.to || "");
    const partId = String(body.partId || "");
    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    if ((from && !DAY.test(from)) || (to && !DAY.test(to))) return e.json(400, { ok: false, error: "日期须为 YYYY-MM-DD" });
    if (from && to && from > to) return e.json(400, { ok: false, error: "起始日不能晚于结束日" });
    const clauses = ["authorId = {:a}"];
    const params = { a: authorId };
    if (from) { clauses.push("dayKey >= {:f}"); params.f = from; }
    if (to) { clauses.push("dayKey <= {:t}"); params.t = to; }
    if (partId) { clauses.push("partId = {:p}"); params.p = partId; }
    const matching = e.app.findRecordsByFilter("mod_event_days", clauses.join(" && "), "dayKey,id", 5001, 0, params);
    const truncated = matching.length > 5000;
    const rows = matching.slice(0, 5000);
    const kinds = {
      jump: { persons: 0, total: 0 },
      download: { persons: 0, total: 0 },
      experience_open: { persons: 0, total: 0 },
      experience: { persons: 0, total: 0 },
    };
    const byPart = new Map();
    const daily = new Map();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const k = r.getString("kind");
      if (!kinds[k]) continue;
      const persons = r.getInt("persons");
      const total = r.getInt("total");
      kinds[k].persons += persons;
      kinds[k].total += total;
      const day = r.getString("dayKey");
      if (!daily.has(day)) daily.set(day, { dayKey: day, kinds: {} });
      const bucket = daily.get(day).kinds;
      if (!bucket[k]) bucket[k] = { persons: 0, total: 0 };
      bucket[k].persons += persons;
      bucket[k].total += total;
      const pid = r.getString("partId");
      let v = byPart.get(pid);
      if (!v) {
        v = { jumpPersons: 0, jumpTotal: 0, dlPersons: 0, dlTotal: 0, expOpenPersons: 0, expDonePersons: 0 };
        byPart.set(pid, v);
      }
      if (k === "jump") { v.jumpPersons += persons; v.jumpTotal += total; }
      else if (k === "download") { v.dlPersons += persons; v.dlTotal += total; }
      else if (k === "experience_open") { v.expOpenPersons += persons; }
      else if (k === "experience") { v.expDonePersons += persons; }
    }
    let earliestDay = "";
    try {
      const first = e.app.findRecordsByFilter("mod_event_days", "authorId = {:a}", "dayKey", 1, 0, { a: authorId });
      earliestDay = first.length && first[0] ? first[0].getString("dayKey") : "";
    } catch (err) { /* 查败 = 空串，看板不标起始日 */ }
    const parts = [];
    byPart.forEach((v, pid) => {
      let title = "（历史作品）";
      try {
        const part = e.app.findRecordById("mod_parts", pid);
        if (part.getString("authorId") === authorId) title = part.getString("title") || title;
      } catch (err) { /* 已删除作品保留统计 */ }
      parts.push({ partId: pid, title: title, jumpPersons: v.jumpPersons, jumpTotal: v.jumpTotal, dlPersons: v.dlPersons, dlTotal: v.dlTotal, expOpenPersons: v.expOpenPersons, expDonePersons: v.expDonePersons });
    });
    return e.json(200, { ok: true, authorId: authorId, from: from, to: to, earliestDay: earliestDay, truncated: truncated, kinds: kinds, parts: parts, daily: Array.from(daily.values()) });
  } catch (err) {
    console.log("[events] mod-stats 路由异常: " + err);
    return e.json(500, { ok: false, error: "汇总失败，请稍后重试" });
  }
});

/* 每日 03:23 清 2 天前的去重账本——去重只需当日+昨日窗口（D2 的 24h），
   人次/次数在 days 表永久留，清 seen 不丢历史。limit 5000 有界，超了明天继续。 */
/* PB 容器时区为 UTC：23:23 UTC = 北京时间次日 03:23（夜间窗口）。 */
cronAdd("mod_event_seen_clean", "23 19 * * *", () => {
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
