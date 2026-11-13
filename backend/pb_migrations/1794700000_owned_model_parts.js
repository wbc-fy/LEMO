/// <reference path="../pb_data/types.d.ts" />
/**
 * M2-b 展柜×改件关系标签（2026-11-12，D4 结构化优先 + 自由文本兜底）：
 *   owned_model_parts：一行 = 「我的某件藏品用了某改件」或「一句自由文本备注」。
 *   - ownedModelId = relation(owned_models) 必填 + cascadeDelete（藏品删标签随删）；
 *     modPartId = relation(mod_parts) 选填 + cascadeDelete（改件删标签随删，不留孤儿）；
 *     自由文本兜底行 = modPartId 空 + note 非空（未收录改件/不想关联时）。
 *   - 归属不靠钩子靠**关系字段跨集合规则**：ownedModelId.ownerId = @request.auth.id
 *     （PB 规则能沿 relation 走一跳，owner 校验零代码；relation 目标存在性也由 PB 保证）。
 *   - 读全公开（list/view=""）：改件条目页反向展装机实例、展柜详情页显标签都要游客可读。
 *   - 唯一索引 (ownedModelId, modPartId, note)：同藏品同改件不重复挂；note 进索引是
 *     因为自由文本行的 modPartId 恒空，不含 note 会撞唯一。
 *   幂等：集合已存在则跳过。
 */
migrate((app) => {
  try {
    app.findCollectionByNameOrId("owned_model_parts");
    return;
  } catch (e) {
    /* 不存在 → 往下建 */
  }

  const owned = app.findCollectionByNameOrId("owned_models");
  const mods = app.findCollectionByNameOrId("mod_parts");

  const col = new Collection({
    name: "owned_model_parts",
    type: "base",
    fields: [
      {
        name: "ownedModelId",
        type: "relation",
        collectionId: owned.id,
        required: true,
        maxSelect: 1,
        cascadeDelete: true,
      },
      {
        name: "modPartId",
        type: "relation",
        collectionId: mods.id,
        required: false,
        maxSelect: 1,
        cascadeDelete: true,
      },
      { name: "note", type: "text", max: 200 },
      { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    ],
    listRule: "",
    viewRule: "",
    createRule: "@request.auth.id != '' && (ownedModelId.ownerId = @request.auth.id || @request.auth.isAdmin = true)",
    updateRule: "@request.auth.id != '' && (ownedModelId.ownerId = @request.auth.id || @request.auth.isAdmin = true)",
    deleteRule: "@request.auth.id != '' && (ownedModelId.ownerId = @request.auth.id || @request.auth.isAdmin = true)",
    indexes: [
      "CREATE UNIQUE INDEX idx_owned_model_parts_pk ON owned_model_parts (ownedModelId, modPartId, note)",
    ],
  });

  app.save(col);
});
