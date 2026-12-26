// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto8f8f5599534","name":"RG 福音战士 初号机 DX 输送台套装","brand":"万代","grade":"RG","productType":"拼装","aliases":"4573102590152 Bandai RG Evangelion EVA Unit-01 DX Transport Platform Set Model Kit","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-evangelion-eva-unit-01-dx-transport-platform-set-model-kit"},
    {"id":"autodb927e9f774","name":"RG 福音战士 三号机 ESV 盾牌套装","brand":"万代","grade":"RG","productType":"拼装","aliases":"Bandai RG Evangelion Unit-03 The Enchanted Shield of Virtue Set Model Kit","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-evangelion-unit-03-the-enchanted-shield-of-virtue-set-model-kit"},
    {"id":"autob189930f726","name":"RG 福音战士 Mark.06","brand":"万代","grade":"RG","productType":"拼装","aliases":"4573102616661 Bandai RG Evangelion Production Model EVA Mark.06 Model Kit","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-evangelion-production-model-eva-mark-06-model-kit"},
    {"id":"auto1a85ba3751e","name":"漫威 毒液 1/12 可动拼装","brand":"FondJoy","grade":"other","productType":"拼装","aliases":"1:12 Venom Action Figure Model Kit","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-venom-action-figure-model-kit"},
    {"id":"auto7dbb585c2e3","name":"漫威 蜘蛛侠 斯塔克战衣 1/12 可动拼装","brand":"FondJoy","grade":"other","productType":"拼装","aliases":"1:12 Spider-Man The Stark Suit Action Figure Model Kit","scale":"1/12","sourceUrl":"https://inshobby.com/products/1-12-spider-man-the-stark-suit-action-figure-model-kit"},
    {"id":"auto70e37c442c6","name":"RG 福音战士 八号机α","brand":"万代","grade":"RG","productType":"拼装","aliases":"4573102609311 Bandai RG Evangelion EVA Unit-08 Alpha Model Kit","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-evangelion-eva-unit-08-alpha-model-kit"},
    {"id":"autod5955362b2c","name":"HG 1/144 无限正义高达与推进器套装（暂定名）","brand":"万代","grade":"HG","productType":"拼装","aliases":"4580886848775 HGCE Infinite Justice Gundam & Booster Unit (Tentative)","scale":"1/144","sourceUrl":"https://www.gundamplanet.com/products/hgce-infinite-justice-gundam-booster-unit-tentative"},
    {"id":"auto4f1cd9b7d9b","name":"HG 1/144 异端高达红色机 飞行背包装备 MBF-P02","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102556028 Bandai HGCE 1/144 MBF-P02 Gundam Astray Red Frame with Flight Unit Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-hgce-1-144-mbf-p02-gundam-astray-red-frame-with-flight-unit-model-kit"}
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
  console.log("[migrate 1800008400] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
