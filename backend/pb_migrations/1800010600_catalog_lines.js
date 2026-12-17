/// <reference path="../pb_data/types.d.ts" />
// 增量扩充产品线。已有适配与展柜标签原样保留。
migrate(app => {
  const additions = [
  "壹理创玩 · 果宝特攻",
  "壹理创玩 · 洛洛历险记",
  "壹理创玩 · 宇宙星神",
  "伊达斯科技 · 诺姆",
  "伊达斯科技 · 萨拉曼德",
  "伊达斯科技 · 144 ULTRA",
  "伊达斯科技 · 阿斯加德",
  "伊达斯科技 · 瓦尔基里",
  "万象聚变 · TMS",
  "万象聚变 · 天启",
  "NUMBER 57 · 傀甲小队",
  "NUMBER 57 · 狩人小队",
  "大火鸟制造 · 未来先锋",
  "大火鸟制造 · 虫机姬",
  "和模线 · 猫狗特攻队",
  "和模线 · 极速猎手",
  "橘猫工业 · 全金属狂潮",
  "将魂姬 · 西游战机",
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
