/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 改件 PC 展示批：upload_jobs 加 pieces（int，默认 0）= 加工时数出的模型分件数。
 *   worker 只写 upload_jobs（教义不变）；钩子职责六把 pieces 复制到 mod_parts.pieceCount
 *   供游客读（upload_jobs 读规则仅本人/超管，游客读不到）。
 *   幂等：字段已在即跳过（只增不改不删）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("upload_jobs");
  } catch (e) {
    return;
  }
  if (collection.fields.getByName("pieces")) return;
  collection.fields.add(new NumberField({ name: "pieces", type: "number", onlyInt: true, min: 0, max: 100000 }));
  app.save(collection);
});