/// <reference path="../pb_data/types.d.ts" />
// 增量扩充产品线。已有适配与展柜标签原样保留。
migrate(app => {
  const additions = [
  "万代 · 真骨彫製法",
  "核金重构 · 紫微星",
  "御模道 · A.T.K.GIRL",
  ];
  for (const [table, name] of [["mod_parts", "fitScopes"], ["owned_models", "productLine"]]) {
    const collection = app.findCollectionByNameOrId(table);
    const field = collection.fields.getByName(name);
    const values = Array.from(new Set([...Array.from(field.values), ...additions]));
    field.values = values;
    if (name === "fitScopes") field.maxSelect = values.length;
    app.save(collection);
  }
}, () => {
  // 既有记录可能已引用新增产品线，回退时不移除合法值。
});
