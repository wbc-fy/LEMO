/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-23 ROADMAP 批 2 B3：索引/搜索/公开读。
 *   ① mod_parts 加 titleHistory（text，旧标题换行累积）：续编改名后搜旧名仍命中
 *     （B3 退出条件）；钩子 modparts.pb.js update 在 title 变更时追加旧值。
 *   ② 按需索引（真实查询组合，仿 1792343520 语法）：
 *     - mod_parts (status,created)：公开目录/分页稳定排序 -created,id 的前缀命中列；
 *     - mod_parts (authorId,status)：作者主页服务端筛选；
 *     - mod_part_kits (partId)/(kitId)：按页拼关联与按机体反查改件。
 *   全部非唯一索引 → 存量数据不致建索引失败；幂等（字段判重 + marker 判重）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  if (!collection.fields.getByName("titleHistory")) {
    collection.fields.add(new TextField({ name: "titleHistory" }));
    app.save(collection);
  }
  const PLAN = [
    { coll: "mod_parts", idx: [
      { marker: "idx_mod_parts_status_created", fields: ["status", "created"] },
      { marker: "idx_mod_parts_author_status", fields: ["authorId", "status"] },
    ]},
    { coll: "mod_part_kits", idx: [
      { marker: "idx_mod_part_kits_partId", fields: ["partId"] },
      { marker: "idx_mod_part_kits_kitId", fields: ["kitId"] },
    ]},
  ];
  for (const entry of PLAN) {
    let coll;
    try { coll = app.findCollectionByNameOrId(entry.coll); } catch (e) { continue; }
    const arr = [];
    for (let i = 0; i < coll.indexes.length; i++) arr.push(String(coll.indexes[i]));
    let changed = false;
    for (const spec of entry.idx) {
      if (arr.some((sql) => sql.indexOf(spec.marker) !== -1)) continue;
      const cols = spec.fields.map((f) => "`" + f + "`").join(",");
      arr.push("CREATE INDEX `" + spec.marker + "` ON `" + entry.coll + "` (" + cols + ")");
      changed = true;
    }
    if (changed) { coll.indexes = arr; app.save(coll); }
  }
}, (app) => {
  const MARKERS = [
    "idx_mod_parts_status_created",
    "idx_mod_parts_author_status",
    "idx_mod_part_kits_partId",
    "idx_mod_part_kits_kitId",
  ];
  for (const name of ["mod_parts", "mod_part_kits"]) {
    let coll;
    try { coll = app.findCollectionByNameOrId(name); } catch (e) { continue; }
    const kept = [];
    for (let i = 0; i < coll.indexes.length; i++) {
      const sql = String(coll.indexes[i]);
      if (!MARKERS.some((m) => sql.indexOf(m) !== -1)) kept.push(sql);
    }
    coll.indexes = kept;
    app.save(coll);
  }
  // titleHistory 列保留（down 不删列：旧名历史是数据，回滚索引不该丢搜索历史）
});