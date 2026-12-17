// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto9b15ef82ff4","name":"虫系列 盎克瓦尔人 突击1型 粉碎者 狂蟒突击队型","brand":"冰感工作室","sourceUrl":"https://toydojo.com/products/sexyice2019-vermin-unkval-assault-type-1-smasher-anaconda-strike-ver","productType":"成品","grade":"other","aliases":"蟲系列 兵感 SexyIce2019 Vermin: Unkval Assault Type 1 – Smasher (Anaconda Strike Ver.)","scale":"1/12"}
  ];

  // 只新增，已有型号及其关联优先。保留快照 ID，让既有型号链接继续有效。
  let added = 0;
  for (const data of products) {
    const matches = app.findRecordsByFilter("kits",
      "id={:id} || name={:name} || sourceUrl={:source} || manualUrl={:source} || (brand={:brand} && productNo!='' && productNo={:code})",
      "", 1, 0, { id:data.id, name:data.name, source:data.sourceUrl, brand:data.brand, code:data.productNo || "" });
    if (matches.length) continue;
    const row = new Record(kits);
    for (const key of Object.keys(data)) row.set(key, data[key]);
    app.save(row);
    added++;
  }
  console.log("[migrate 1800009900] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
