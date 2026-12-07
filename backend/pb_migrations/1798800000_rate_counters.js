/// <reference path="../pb_data/types.d.ts" />
/**
 * R-12 复审：业务限流独立原子计数表 rate_counters（2026-12-07）。
 *
 * 为什么需要独立表：批次 7 的 R-12 用 `findRecordsByFilter("comments", "authorId=…
 * && created>=…")` 数**业务记录**来判超额。用户/管理员把评论/私信/关注/举报删掉后，
 * 计数瞬间归零 → 「删了再发」可无限绕过；且并发下「先查后写」没有占位语义。
 * 本表把限流计数与业务记录解耦：计数只增不减（按固定窗口分桶），删业务行不影响额度。
 *
 * 结构：
 *   - bucket      计数桶，形如 comment:user:<uid> / comment:target:<postId> /
 *                 dm:user:<uid> / dm:peer:<uid>:<peer> / follow:user:<uid> /
 *                 follow:target:<uid> / report:user:<uid> / report:target:<targetId>；
 *   - windowStart 固定窗口起点，定长 UTC "YYYY-MM-DD HH:MM:SS"（服务端向下取整，
 *                 **不接受客户端输入**）；
 *   - count       窗口内已消费次数，只由单条原子 SQL
 *                 `INSERT … ON CONFLICT(bucket,windowStart) DO UPDATE SET count=count+1
 *                  WHERE count < {:limit}` 维护（rowsAffected=0 即超额）。
 *
 * 唯一索引 (bucket,windowStart) 是 ON CONFLICT 的锚点，也是并发正确性的地基
 * （SQLite 写锁串行化：40 并发同一账号时恰好 limit 个 rowsAffected=1）。
 *
 * 规则全 null = 仅服务端/超管可见：客户端永远不需要（也不应该）直接读写计数表。
 * 过期窗口由 cron（ratecounters.pb.js，每日 03:43）清理 3 天前的行。
 *
 * ⚠️ 建表范式：构造器 fields 只认普通对象（字段类实例会被静默剥掉，LESSONS §八.11）；
 *    Autodate 显式追加（最小建表不自动补时间戳，LESSONS §八.1）。
 * 迁移后**回读字段/索引并断言**，缺一即抛错（失败关闭，1798700000 同款教义）。
 * down：整表删除（计数是瞬时窗口数据，丢弃无业务损失）。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("rate_counters");
    return; // 幂等：已存在即跳过
  } catch (e) { /* 不存在 → 创建 */ }

  const collection = new Collection({
    type: "base",
    name: "rate_counters",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "bucket", type: "text", required: true },
      { name: "windowStart", type: "text", required: true },
      /* 不设 required：NumberField 的零值语义容易与“未填”混淆；写入恒 >= 1 */
      { name: "count", type: "number", onlyInt: true, min: 0 },
    ],
    indexes: [
      "CREATE UNIQUE INDEX `idx_rate_counters_bucket_window` ON `rate_counters` (`bucket`, `windowStart`)",
    ],
  });
  collection.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
  collection.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
  app.save(collection);

  /* 回读验证：内存对象改过不等于落库成功（PB 字段是活视图，仍以读回为准） */
  const fresh = app.findCollectionByNameOrId("rate_counters");
  const names = fresh.fields.fieldNames();
  const required = ["bucket", "windowStart", "count", "created", "updated"];
  for (let i = 0; i < required.length; i++) {
    if (names.indexOf(required[i]) === -1) {
      throw new Error("rate_counters 缺字段 " + required[i] + "（读回: " + names.join(",") + "）");
    }
  }
  let hasIndex = false;
  const indexes = fresh.indexes;
  for (let i = 0; i < indexes.length; i++) {
    if (String(indexes[i]).indexOf("idx_rate_counters_bucket_window") !== -1) hasIndex = true;
  }
  if (!hasIndex) {
    throw new Error("rate_counters 唯一索引未落库: " + String(indexes));
  }
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("rate_counters");
    app.delete(collection);
  } catch (e) { /* 已不存在 */ }
});
