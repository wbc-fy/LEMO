// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"autocd46c610457","name":"ND-01B Skullbird 与 Baza 双机套装","brand":"大火鸟制造","productType":"拼装","aliases":"大火鳥製造 1/60 ND-01B フューチャーバンガード スカルバード＆バザ プラモデル","scale":"1/60","grade":"other","sourceUrl":"https://77figure.com/products/big-firebird-1-60-nd-01b-future-vanguard-skull-bird-baza-model-kit"},
    {"id":"autof85f6344e34","name":"NZS-05-3 雷神 托尔","brand":"和模线","productType":"拼装","aliases":"和模線 NZS-05-3 「ノンゼロ-神々のエントロピー」トール プラモデル　再版","scale":"1/100","grade":"other","sourceUrl":"https://77figure.com/products/hemoxian-nzs-05-3-thor-mecha"},
    {"id":"auto3d36172efb6","name":"Franz-α 蓝白配色 模道大会限定版","brand":"酋长大陆","productType":"拼装","aliases":"酋長大陸 1/144 フランツ アルファ ブルー＆ホワイトVer. 模道大会限定版 プラモデル","scale":"1/144","grade":"other","sourceUrl":"https://77figure.com/products/sheik-mainland-1-144-franz-alpha-blue-white-version-limited-edition-model-kit"},
    {"id":"autof5efd8cfe45","name":"30MF Meteoric Ironsamurai 陨铁武士","brand":"万代","productType":"拼装","aliases":"30 Minutes Fantasy #20 Meteoric Ironsamurai Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/30mf-meteoric-ironsamurai"},
    {"id":"autod748d89971f","name":"拳皇 XIV 麻宫雅典娜 DI-FG-03","brand":"异次元重工","productType":"拼装","aliases":"異次元重工 DI-FG-03 『THE KING OF FIGHTERS XIV』麻宮アテナ プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/degenerator-industry-di-fg-03-asamiya-athena"},
    {"id":"autoc460c9e67c7","name":"B.Duck 嘻哈鸭","brand":"SOSKILL","productType":"拼装","aliases":"SOSKILL x B.Duck ヒップホップダック プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/soskill-b-duck-hip-hop-duck-model-kit"},
    {"id":"auto7b58978deaa","name":"MG 自由高达 Ver.2.0 交错对比色 透明蓝","brand":"万代","productType":"拼装","aliases":"MG 1/100 Freedom Gundam Ver.2.0 (Cross Contrast Colors / Clear Blue)","scale":"1/100","grade":"MG","sourceUrl":"https://gundam-store.dk/products/mg-1-100-freedom-gundam-ver-2-0-cross-contrast-colors-clear-blue"},
    {"id":"auto1a7c60d9e40","name":"PLAMATEA 超星神 Sazer Tarious","brand":"Max Factory","productType":"拼装","aliases":"Chouseishin Gransazer Plamatea Plastic Model Kit Sazer Tarious 16 cm","grade":"other","sourceUrl":"https://gundam-store.dk/products/chouseishin-gransazer-plamatea-plastic-model-kit-sazer-tarious-16-cm"},
    {"id":"autofdc3ee9bec6","name":"CD-TGM-02C 天罚 蓝色限定版","brand":"藏道模型","productType":"拼装","aliases":"蔵道模型 CangDao Model CD-TGM-02C TGM 天罰 ブルー限定版 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-tgm-02c-tgm-tianfa-blue-limited-version-model-kit"},
    {"id":"autod05c50ba670","name":"CD-TGM-01C Tian Wei 粉色限定版","brand":"藏道模型","productType":"拼装","aliases":"蔵道模型 CangDao Model CD-TGM-01C TGM 天未 ピンク限定版 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-tgm-01c-tgm-tianwei-pink-limited-version-model-kit"},
    {"id":"autod96220eddf4","name":"宇宙骑士 Tekkaman Blade 透明色限定版","brand":"橘猫工业","productType":"拼装","aliases":"橘猫工業 宇宙の騎士テッカマンブレード テッカマンブレード[クリアカラー限定ヴァージョン] モデルキット","grade":"other","sourceUrl":"https://77figure.com/products/orange-cat-industry-tekkaman-blade-clear-color"},
    {"id":"autobd0fbb97866","name":"黑暗骑士三部曲 猫女","brand":"将魂姬","productType":"拼装","aliases":"将魂姫 MS General ダークナイト トリロジー キャットウーマン プラモデル","scale":"1/10","grade":"other","sourceUrl":"https://77figure.com/products/ms-general-the-dark-knight-trilogy-catwoman-model-kit"},
    {"id":"auto077aa1ffe67","name":"七宗罪 傲慢","brand":"将魂姬","productType":"拼装","aliases":"将魂姫 MS General 七つの大罪 傲慢 モデルキット","grade":"other","sourceUrl":"https://77figure.com/products/msg-msgeneral-seven-deadly-sins-pride"},
    {"id":"auto95a3ed52b3e","name":"赵云与乘黄 Ver.2.0","brand":"将魂姬","productType":"拼装","aliases":"将魂姫 MS General 趙雲 & 乗黄 2.0 バージョン プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/ms-general-zhao-yun-x-cheng-huang-version-2-model-kit"},
    {"id":"auto3680f23dd95","name":"MNP-XH08 威远式 禁卫军","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH08 威遠式 禁衛軍 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh08-wei-yuan-style-imperial-guard-version-model-kit"},
    {"id":"auto0f037239ea6","name":"MG 沙扎比 Ver.Ka 机械透明版","brand":"万代","productType":"拼装","aliases":"MG 1/100 Sazabi Ver.Ka (Mechanical Clear)","scale":"1/100","grade":"MG","sourceUrl":"https://gundam-store.dk/products/mg-1-100-sazabi-ver-ka-mechanical-clear"},
    {"id":"auto2dc57a6c7d2","name":"MG 新安洲 高达基地限定 机械透明版","brand":"万代","productType":"拼装","aliases":"MG 1/100 Gundam Base Limited Sinanju (Mechanical Clear)","scale":"1/100","grade":"MG","sourceUrl":"https://gundam-store.dk/products/mg-1-100-gundam-base-limited-sinanju-mechanical-clear"},
    {"id":"autodc0bff773b6","name":"SD BB战士 331 武田信玄顽驮无","brand":"万代","productType":"拼装","aliases":"SD Gundam BB Senshi 331 Takeda Shingen Gundam","grade":"other","sourceUrl":"https://gundam-store.dk/products/sd-gundam-bb-senshi-331-takeda-shingen-gundam"}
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
  console.log("[migrate 1800008900] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
