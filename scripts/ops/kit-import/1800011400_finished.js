// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto1b58edf5b30","name":"S.H.Figuarts 假面骑士极狐 IX 九尾形态","brand":"万代","productType":"成品","aliases":"SHF 假面骑士极狐九尾 MK9 MKIX Geats IX GeatsIX 极狐9 ギーツIX 九尾白狐 Bandai S.H. Figuarts Kamen Rider Geats IX PVC ABS Poseable Figure","grade":"other","sourceUrl":"https://japan-figure.com/products/bandai-s-h-figuarts-kamen-rider-geats-ix-pvc-abs-poseable-figure"},
    {"id":"auto1a14f951d09","name":"S.H.Figuarts 真骨彫製法 假面骑士BLACK 影月 暗影闪光版","brand":"万代","productType":"成品","aliases":"真骨雕 真骨雕制法 真骨彫 SHF 影月 Shadow Flash S.H.Figuarts Shinkocchou Seihou Shadow Moon Shadow Flash Edition (Masked Rider)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/s-h-figuarts-shinkocchou-seihou-shadow-moon-shadow-flash-edition-masked-rider"},
    {"id":"auto12d16bbeba4","name":"S.H.Figuarts 真骨彫製法 假面骑士BLACK 帝王石闪光版 初回限定台座","brand":"万代","productType":"成品","aliases":"真骨雕 真骨雕制法 真骨彫 SHF 黑日 Kingstone Flash S.H.Figuarts Shinkocchou Seihou Masked Rider Black Kingstone Flash Edition [First Release] (Masked Rider)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/s-h-figuarts-shinkocchou-seihou-masked-rider-black-kingstone-flash-edition-first-release-masked-rider"},
    {"id":"autocc35717c9e0","name":"S.H.Figuarts 真骨彫製法 假面骑士亚极陀 大地形态 25周年版","brand":"万代","productType":"成品","aliases":"真骨雕 真骨雕制法 真骨彫 SHF 亚极陀 亚极驼 Agito S.H.Figuarts Shinkocchou Seihou Masked Rider Agito Grand Form 25th Anniversary Ver.","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/s-h-figuarts-shinkocchou-seihou-masked-rider-agito-grand-form-25th-anniversary-ver"}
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
  console.log("[migrate 1800011400] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
