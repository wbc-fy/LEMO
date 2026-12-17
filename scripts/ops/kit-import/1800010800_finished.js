// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"autoaff7089c557","name":"figma 683-DX 毁灭战士 黑暗时代 Doom Slayer 豪华版","brand":"Good Smile","productType":"成品","aliases":"DOOM: THE DARK AGES - figma DOOM SLAYER - DOOM: THE DARK AGES ver. DX Edition Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-doom-slayer-doom-the-dark-ages-ver-dx-edition-66570"},
    {"id":"auto940290dec8b","name":"figma 683 毁灭战士 黑暗时代 Doom Slayer","brand":"Good Smile","productType":"成品","aliases":"DOOM: The Dark Ages  - figma DOOM SLAYER - DOOM: THE DARK AGES ver. Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-doom-slayer-dark-ages-ver-15543"},
    {"id":"auto11e41422f70","name":"虫机姬 斗子","brand":"大火鸟制造","productType":"成品","aliases":"大火鳥製造 虫機姫 カブト","grade":"other","sourceUrl":"https://77figure.com/products/big-firebird-insect-machine-princess-kabuto"},
    {"id":"auto9360fda76ab","name":"figma 658-DX 葬送的芙莉莲 芙莉莲 豪华版","brand":"Good Smile","productType":"成品","aliases":"FRIEREN FIGMA FRIEREN DX EDITION AF","grade":"other","sourceUrl":"https://gundam-store.dk/products/frieren-figma-frieren-dx-edition-af"},
    {"id":"auto53a4779a9fe","name":"figma 658 葬送的芙莉莲 芙莉莲","brand":"Good Smile","productType":"成品","aliases":"FRIEREN FIGMA FRIEREN AF","grade":"other","sourceUrl":"https://gundam-store.dk/products/frieren-figma-frieren-af"},
    {"id":"auto71893c15ca9","name":"figma 626-DX 王国之泪 林克 豪华版","brand":"Good Smile","productType":"成品","aliases":"figma 626-DX Link Tears of the Kingdom Ver. DX Edition (The Legend of Zelda)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-626-dx-link-tears-of-the-kingdom-ver-dx-edition-the-legend-of-zelda"},
    {"id":"autoc0ea9a58695","name":"figma 654 火焰之纹章 风花雪月 贝雷丝","brand":"Good Smile","productType":"成品","aliases":"figma 654 Female Byleth (Fire Emblem: Three Houses)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-654-female-byleth-fire-emblem-three-houses"},
    {"id":"autoc7de1a2a59e","name":"METAL BUILD 龙鳞 兰斯洛特·阿尔比昂 20周年版","brand":"万代","productType":"成品","aliases":"METAL BUILD Dragon Scale Lancelot Albion (20th Anniversary Edition) (Code Geass)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/metal-build-dragon-scale-lancelot-albion-20th-anniversary-edition-code-geass"},
    {"id":"autob0364cd30b1","name":"ROBOT魂 MSM-07S 夏亚专用魔蟹 ver. A.N.I.M.E.","brand":"万代","productType":"成品","aliases":"Robot Spirits MSM-07S Z'Gok (Char Custom) Ver. A.N.I.M.E.","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-msm-07s-zgok-char-custom-ver-a-n-i-m-e"},
    {"id":"autoff222348d3e","name":"ROBOT魂 MSZ-006 Z高达 ver. A.N.I.M.E.","brand":"万代","productType":"成品","aliases":"Robot Spirits MSZ-006 Zeta Gundam Ver. A.N.I.M.E.","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-msz-006-zeta-gundam-ver-a-n-i-m-e"},
    {"id":"autoc12e5bba35a","name":"ROBOT魂 RX-178 高达 Mk-II 奥古版 ver. A.N.I.M.E.","brand":"万代","productType":"成品","aliases":"Robot Spirits RX-178 Gundam Mk-II AEUG Ver. A.N.I.M.E.","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/robot-spirits-rx-178-gundam-mk-ii-aeug-ver-a-n-i-m-e"}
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
  console.log("[migrate 1800010800] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
