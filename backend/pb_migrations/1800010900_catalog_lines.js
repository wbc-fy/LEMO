/// <reference path="../pb_data/types.d.ts" />
// 增量扩充产品线。已有适配与展柜标签原样保留。
migrate(app => {
  const additions = [
  "小T · 龙纹镖局",
  "小T · 铁啸",
  "ZZA Model · 斗战",
  "ZZA Model · GZSS",
  "ZZA Model · 蓝焰",
  "铭匠传 · 蓝鲸",
  "铭匠传 · 清盛",
  "铭匠传 · 逍遥子",
  "铭匠传 · 天狗判官",
  "Sunday Hobby · 始皇帝",
  "Sunday Hobby · 逍遥子",
  "SOSKILL · 流云仙子",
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
