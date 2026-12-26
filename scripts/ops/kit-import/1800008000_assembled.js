// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto58e55c851d3","name":"机甲少女 Wilber Nine","brand":"寿屋","grade":"other","productType":"拼装","aliases":"FRAME ARMS GIRL WILBER NINE","sourceUrl":"https://g2bgundamstore.com/products/frame-arms-girl-wilber-nine"},
    {"id":"auto53325b52d5e","name":"机甲少女 Durga I Save the Queen 版","brand":"寿屋","grade":"other","productType":"拼装","aliases":"FRAME ARMS GIRL DURGA I SAVE THE QUEEN Ver.","sourceUrl":"https://g2bgundamstore.com/products/frame-arms-girl-durga-i-save-the-queen-ver"},
    {"id":"autoffd9522f458","name":"机甲少女 Hresvelgr Cornix","brand":"寿屋","grade":"other","productType":"拼装","aliases":"FRAME ARMS GIRL HRESVELGR=CORNIX","sourceUrl":"https://g2bgundamstore.com/products/frame-arms-girl-hresvelgr-cornix"},
    {"id":"autoff1068a57b0","name":"机甲少女 Magatsuki Houten","brand":"寿屋","grade":"other","productType":"拼装","aliases":"Kotobukiya Frame Arms Girl Magatsuki Houten Model Kit","sourceUrl":"https://www.gunplastyle.com/products/kotobukiya-frame-arms-girl-magatsuki-houten-model-kit"},
    {"id":"auto1e917d0d2f0","name":"创彩少女庭园 早乙女瑠衣 运动服 Midnight Onyx","brand":"寿屋","grade":"other","productType":"拼装","aliases":"4934054084005 Sousai Shoujo Teien Rui Saotome (Touou High School Tracksuit Ver.) (Dreaming Style Midnight Onyx) 1/10 Scale Model Kit","scale":"1/10","sourceUrl":"https://www.usagundamstore.com/products/sousai-shoujo-teien-rui-saotome-touou-high-school-tracksuit-ver-dreaming-style-midnight-onyx-1-10-scale-model-kit"},
    {"id":"auto29f655c2b1f","name":"创彩少女庭园 药师寺久远 校服 Diamond Heroine","brand":"寿屋","grade":"other","productType":"拼装","aliases":"4934054073788 Sousai Shoujo Teien Touou High School Uniform Kuon Yakushiji (Dreaming Style Diamond Heroine Ver.) 1/10 Scale Model Kit","scale":"1/10","sourceUrl":"https://www.usagundamstore.com/products/sousai-shojo-teien-kuon-yakushiji-touou-high-school-uniform-dreaming-style-diamond-heroine1-10-scale-model-kit"},
    {"id":"auto33790882a22","name":"EG 1/144 强袭高达","brand":"万代","grade":"other","productType":"拼装","aliases":"4573102634917 Bandai EG Entry Grade 1/144 Strike Gundam","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-entry-grade-1-144-strike-gundam"},
    {"id":"autocc448ea9b59","name":"MG 1/100 吉姆狙击型 II RGM-79SP","brand":"万代","grade":"MG","productType":"拼装","aliases":"4573102635129 Bandai MG 1/100 RGM-79SP GM Sniper II Model Kit","scale":"1/100","sourceUrl":"https://www.gunplastyle.com/products/bandai-mg-1-100-gm-sniper-ii-model-kit"},
    {"id":"auto4a35bf63f47","name":"HAND SCALE Magatsuki","brand":"寿屋","grade":"other","productType":"拼装","aliases":"HAND SCALE MAGATSUKI","sourceUrl":"https://g2bgundamstore.com/products/hand-scale-magatsuki"},
    {"id":"autob8e3b1193ad","name":"HG 1/144 炮击型扎古勇士 ZGMF-1000/A1","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102579195 Bandai HG 1/144 ZGMF-1000/A1 Gunner Zaku Warrior Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-hg-1-144-zgmf-1000-a1-gunner-zaku-warrior-model-kit"},
    {"id":"autocfe4b031168","name":"MG 1/100 飞翼高达 TV 版 XXXG-01W","brand":"万代","grade":"MG","productType":"拼装","aliases":"4573102641298 Bandai MG 1/100 XXXG-01W Wing Gundam Model Kit","scale":"1/100","sourceUrl":"https://www.gunplastyle.com/products/bandai-mg-1-100-xxxg-01w-wing-gundam-model-kit"},
    {"id":"auto5533a6ab0c4","name":"HG 1/144 马拉赛 RMS-108","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102579522 Bandai HGUC 1/144 RMS-108 Marasai Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-hguc-1-144-rms-108-marasai-model-kit"},
    {"id":"autodc6c948fe85","name":"HG 1/144 锡蒙力高达 骑兵型 ASW-G-66","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102579478 Bandai HGIBO 1/144 ASW-G-66 Gundam Kimaris Trooper Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-hgibo-1-144-asw-g-66-gundam-kimaris-trooper-model-kit"},
    {"id":"auto2d45e67487a","name":"HG 1/100 毁灭豹式高达","brand":"万代","grade":"HG","productType":"拼装","aliases":"4580886845385 HG 1/100 Gundam Leopard Destroy","scale":"1/100","sourceUrl":"https://www.gundamplanet.com/products/hg-1-100-gundam-leopard-destroy"}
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
  console.log("[migrate 1800008000] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
