/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-15 STL 批 + sweep 潜雷同批收口：upload_jobs.stage 值表补 "swept" / "skipped"。
 *   - "swept"：worker sweepOnce 自 11-11 起就写这个值（index.mjs:120），但建表迁移
 *     1793770000 的 select 值表只有 download/optimize/upload/verify —— PATCH 会被
 *     PB 判 400，sweep 首跑即炸（生产尚未跑到 = 潜雷未爆，本条是幂等 ensure 迁移）。
 *   - "skipped"：STL 不加工直播原始件（王睿 11-15 拍），worker 见 .stl 键只 head
 *     记字节进配额账、不取字节，stage=skipped 结案。
 *   幂等：值已在表里即跳过（与 1794600000 同款 append 守卫）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("upload_jobs");
  } catch (e) {
    return; // 集合不存在（本条只在 1793770000 之后应用）
  }

  const field = collection.fields.getByName("stage");
  if (!field) return;
  const values = field.values || [];
  let changed = false;
  for (const v of ["swept", "skipped"]) {
    if (values.indexOf(v) === -1) {
      values.push(v);
      changed = true;
    }
  }
  if (changed) {
    field.values = values;
    app.save(collection);
  }
});
