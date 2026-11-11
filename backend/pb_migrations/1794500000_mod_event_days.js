/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-h 事件计数两表（2026-11-11，D2 口径存储面，counters.pb.js 的 post_views 同款范式）：
 *   mod_event_seen  = 去重账本：一行 = 一个 (改件, 种类, 日, 去重键)，UNIQUE 四元组是权威道；
 *                     dedupKey = hs256(ip+ua+link+kind+day+盐) 截断——D2「同 IP+UA 同链接 24h
 *                     计 1 人次」；原始 IP/UA 不落库（只落加盐哈希），盐 = LEMO_EVENT_SALT。
 *   mod_event_days  = 日聚合：persons=去重人次、total=总次数；自增走 SQL 表达式
 *                     （COALESCE+1，P0-3 原子化教义：读-改-写会丢并发首访的更新）。
 *   两表写 = null（仅 events.pb.js 路由以 e.app 权威写）；读 = 本人||超管（权限隔离：
 *     PB 规则不能 join，authorId 冗余进两表，由钩子从 mod_parts 现查现盖）。
 *   seen 只留当日+昨日窗口（cron 清 2 天前，counters 同款错峰），persons/total 在 days 表
 *   永久留 = 看板历史曲线的基础。
 *   不做反刷（D2 明写）：dedupKey 由客户端影响不了（钩子侧算），但刷 total 无闸——接受。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("mod_event_days");
    return; // 幂等：已建过直接走人
  } catch (e) {
    /* 不存在 → 往下建 */
  }

  const days = new Collection({
    name: "mod_event_days",
    type: "base",
    fields: [
      { name: "partId", type: "text", required: true },
      { name: "authorId", type: "text", required: true },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["jump", "download"] },
      { name: "dayKey", type: "text", required: true },
      // required 刻意不开：PB 的 required number 按 IsZero 判空，首写 persons=0/total=0
      // 会被拒（"cannot be blank"，11-11 真库探针实证）；空值兜底在 SQL 自增的 COALESCE 侧。
      { name: "persons", type: "number" },
      { name: "total", type: "number" },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    listRule: "@request.auth.id != '' && (authorId = @request.auth.id || @request.auth.isAdmin = true)",
    viewRule: "@request.auth.id != '' && (authorId = @request.auth.id || @request.auth.isAdmin = true)",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    indexes: ["CREATE UNIQUE INDEX idx_mod_event_days_pk ON mod_event_days (partId, kind, dayKey)"],
  });
  app.save(days);

  const seen = new Collection({
    name: "mod_event_seen",
    type: "base",
    fields: [
      { name: "partId", type: "text", required: true },
      { name: "kind", type: "select", required: true, maxSelect: 1, values: ["jump", "download"] },
      { name: "dayKey", type: "text", required: true },
      { name: "dedupKey", type: "text", required: true },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    ],
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    indexes: [
      "CREATE UNIQUE INDEX idx_mod_event_seen_pk ON mod_event_seen (partId, kind, dayKey, dedupKey)",
    ],
  });
  app.save(seen);
});
