// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto66e5dddb8fa","name":"无限夺体 艾莉与食人魔","brand":"和模线","productType":"成品","aliases":"和模線 「無限奪体ハートウォーリア」エリー＆オーガ 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/hemoxian-heart-warrior-ellie-ogre"},
    {"id":"auto8da02e311ef","name":"战锤40K 机械修会 卡斯特兰机器人 重型磷光爆破枪型","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』機械修会 カステランロボット ヘビーフォスファーブラスター付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-adeptus-mechanicus-kastelan-robot-with-heavy-phosphor-blaster"},
    {"id":"auto6262f6df5ce","name":"战星辰 远征军 Tyrant Mecha 02","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 悽愴たる遠征軍 タイラント メカ 02 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-sorrow-expeditionary-forces-tyrant-mecha-02"},
    {"id":"auto808192dad8e","name":"战锤40K 钛帝国 XV8 危机战斗服 02 Shas'ui","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー40K』タウ・エンパイアXV8バトルスーツ02シャス＝ウイ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-tau-empire-xv8-crisis-battlesuit-02"},
    {"id":"auto3f30cc5f1ec","name":"御魂使 铸馗","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/72 御魂使 鋳馗 塗装済み可動フィギュア","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-soul-master-zhu-kui"},
    {"id":"auto82ee273a2dd","name":"战锤40K 钛帝国 XV8 危机战斗服 01 Shas'vre","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー40K』タウ・エンパイアXV8バトルスーツ01シャス＝ヴレ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-tau-empire-xv8-crisis-battlesuit-01"},
    {"id":"auto382f616be1b","name":"CD-07W 影域众 飐冥 白幽灵版","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/72 CD-07W「影蜮衆」忍者・飐冥 白い幽霊バージョン 塗装済み可動フィギュア","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-07a-ninja-zhan-ming-white-ghost-version"},
    {"id":"autoee441bf72bd","name":"影域众 浊影 武斗版","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 「影蜮衆」濁影 武闘版 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-shadow-of-the-shadows-turbid-shadow-fighting-version"},
    {"id":"auto7258e6fdd78","name":"匠心级 大空魔龙 凯王","brand":"模寿","productType":"成品","aliases":"Great Sky Demon Dragon Gaiking Gokin Action Figure","grade":"other","sourceUrl":"https://inshobby.com/products/great-sky-demon-dragon-gaiking-gokin-action-figure"},
    {"id":"auto64f1c1ff634","name":"UBP-R02T 卓越级 解限机 矛隼","brand":"模寿","productType":"成品","aliases":"UBP-R02T Mecha Break Striker Model Falcon","grade":"other","sourceUrl":"https://inshobby.com/products/ubp-r02t-mecha-break-striker-model-falcon"},
    {"id":"auto6e03fab2bfe","name":"SP-XH02 星烁级 天立星 雷声普化 闻仲","brand":"摩动核","productType":"成品","aliases":"摩動核 Motor Nuclear SP-XH02 星烁級 天立星-雷声普化 聞仲 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnq-sp-xh02-star-spark-grade-wen-zhong"},
    {"id":"auto9c363bb4792","name":"figma 587 女神异闻录5 皇家版 Violet","brand":"Max Factory","productType":"成品","aliases":"figma 587 Violet (Persona5 Royal)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-587-violet-persona5-royal"},
    {"id":"auto06cb65f0817","name":"figma 669 雪初音 Crystal Snow 版","brand":"Good Smile","productType":"成品","aliases":"figma 669 Snow Miku: Crystal Snow Ver.","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-669-snow-miku-crystal-snow-ver"}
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
  console.log("[migrate 1800010500] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
