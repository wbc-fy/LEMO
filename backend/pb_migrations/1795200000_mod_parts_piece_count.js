/// <reference path="../pb_data/types.d.ts" />
/**
 * 2026-11-16 改件 PC 展示批：mod_parts 加 pieceCount（int，默认 0）= 模型分件数（公开读）。
 *   写入方不是 worker（worker 只写 upload_jobs 教义）：钩子职责六在任务 succeeded 时
 *   把 upload_jobs.pieces 复制到这里（processedKey 回写同款权限路径 e.app.save 绕规则）。
 *   0 = 未知/未加工（STL 直播件钩子也会写 1）；卡片仅在 >0 时显示「N 分件」。
 *   幂等：字段已在即跳过（只增不改不删）。
 */
migrate((app) => {
  let collection;
  try {
    collection = app.findCollectionByNameOrId("mod_parts");
  } catch (e) {
    return;
  }
  if (collection.fields.getByName("pieceCount")) return;
  collection.fields.add(new NumberField({ name: "pieceCount", type: "number", onlyInt: true, min: 0, max: 100000 }));
  app.save(collection);
});