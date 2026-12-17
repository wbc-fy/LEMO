// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto7b243c04f21","name":"先祖效应 先锋级 湖中骑士 兰斯洛特 典藏版","brand":"模寿","productType":"拼装","aliases":"Moshow 模寿 MSF0001D ヴァンガード級 湖の騎士 ランスロット コレクターズ版 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/moshow-msf0001d-vanguard-class-lancelot-of-the-lake-collector-s-version-model-kit"},
    {"id":"autoe4b96cc4fa7","name":"先祖效应 先锋级 湖中骑士 兰斯洛特 标准版","brand":"模寿","productType":"拼装","aliases":"Moshow 模寿 MSF001 ヴァンガード級 湖の騎士 ランスロット 通常版 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/moshow-msf001-vanguard-class-lancelot-of-the-lake-standard-version-model-kit"},
    {"id":"autocdec26e6e35","name":"CD-SK-03 白银骑士团 克尔柏洛斯","brand":"藏道模型","productType":"拼装","aliases":"地狱三头犬 Cerberus 蔵道模型 CangDao Model 1/144 CD-SK-03 白銀騎士団 ケルベロス プラモデル","scale":"1/144","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-1-144-cd-sk-03-silver-knights-cerberus-model-kit"},
    {"id":"auto7481f72c04f","name":"A.T.K.GIRL 九尾狐 妲己","brand":"御模道","productType":"拼装","aliases":"御模道 圣斯基 SOSKILL Daji 御模道 1/12 「A.T.K.GIRL」 妲己 プラモデル","scale":"1/12","grade":"other","sourceUrl":"https://77figure.com/products/eastern-model-1-12-atk-girl-daji-model-kit"},
    {"id":"auto8ca112a4f89","name":"超限零点 NBD-009 孤影 单体版","brand":"和模线","productType":"拼装","aliases":"和模線 1/10 NBD-009 超限零点 孤影 単体版 プラモデル","scale":"1/10","grade":"other","sourceUrl":"https://77figure.com/products/hemoxian-1-10-nbd-009-over-zero-lone-shadow-single-unit-version-model-kit"},
    {"id":"auto2c23d23d755","name":"解限机 UBP-A04S 黑豹","brand":"将魂姬","productType":"拼装","aliases":"将魂姫 MS General 1/10 UBP-A04S Mecha Break 黑豹 プラモデル","scale":"1/10","grade":"other","sourceUrl":"https://77figure.com/products/ms-general-1-10-ubp-a04s-mecha-break-panther-model-kit"},
    {"id":"auto15c4d03f738","name":"A.T.K.GIRL 吸血鬼 卡米拉","brand":"御模道","productType":"拼装","aliases":"御模道 1/12 「A.T.K.GIRL」吸血鬼 カーミラ プラモデル","scale":"1/12","grade":"other","sourceUrl":"https://77figure.com/products/eastern-model-1-12-atk-girl-vampire-carmilla"},
    {"id":"auto0a0f1524748","name":"紫微星·白","brand":"核金重构","productType":"拼装","aliases":"大漫匠 AniMester Polestars White Ziwei 白娘子 AniMester 1/12 紫微星・白 プラモデル","scale":"1/12","grade":"other","sourceUrl":"https://77figure.com/products/animester-polestars-white-model-kit"}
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
  console.log("[migrate 1800011300] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
