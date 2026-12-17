// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"autoad9f280853a","name":"CD-DB-01W 四圣兽 玉螭·苍龙","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model CD-DB-01W 四聖獣 玉螭・蒼龍 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-db-01w-yuchi-azure-dragon"},
    {"id":"autoed762f073e9","name":"METAL ROBOT魂 高达 ZERO XARX-ZERO","brand":"万代","productType":"成品","aliases":"Metal Robot Spirits Gundam ZERO (Mobile Suit Gundam RG XARX-ZERO)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/metal-robot-spirits-gundam-zero-mobile-suit-gundam-rg-xarx-zero"},
    {"id":"auto8a94ee6dfb9","name":"ROBOT魂 机动警察 英格拉姆2号机与98式特型指挥车","brand":"万代","productType":"成品","aliases":"Robot Spirits Ingram 2nd with Type 98 Special Command Vehicle (Mobile Police Patlabor)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-ingram-2nd-with-type-98-special-command-vehicle-mobile-police-patlabor"},
    {"id":"autoc5dd0bf1149","name":"ROBOT魂 机动警察 鹰狮 Griffon 双单元套装","brand":"万代","productType":"成品","aliases":"Robot Spirits Griffon [Twin Unit Set] (Mobile Police Patlabor)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-griffon-twin-unit-set-mobile-police-patlabor"},
    {"id":"auto641b60ae0dc","name":"ROBOT魂 圣战士丹拜因 Zwarth H.D.版","brand":"万代","productType":"成品","aliases":"Robot Spirits Zwarth (H.D.) (Aura Battler Dunbine)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-zwarth-h-d-aura-battler-dunbine"}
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
  console.log("[migrate 1800011100] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
