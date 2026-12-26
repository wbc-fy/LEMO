// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto0815b3dbcf5","name":"战锤 40K 极限战士 老兵军士 Aeontas","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ウルトラマリン インターセッサー ベテランサージャント ブラザー・エオンタス","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-ultramarines-intercessor-veteran-sergeant-brother-aeontas"},
    {"id":"auto54eb1060ddf","name":"战锤 40K 猩红屠戮者 Karvult","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』カオス スペース マリーン 真紅の殺戮 ブラザー カルバルト塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-chaos-space-marines-crimson-slaughter-brother-karvult"},
    {"id":"autodfa9f94ec6b","name":"战锤 40K 圣血天使 终结者 突击炮版","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ブラッド エンジェルズ ターミネーター分隊 ターミネーター アサルト キャノン付き 塗装済み可動フィギユア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-blood-angels-terminator-squad-terminator-w-assault-cannon"},
    {"id":"autobb6d6a0525f","name":"战锤 40K 圣血天使 终结者 风暴爆弹枪版","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ブラッド エンジェルズ ターミネーター分隊 ターミネーター ストーム ボルター付き 塗装済み可動フィギユア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-blood-angels-terminator-squad-terminator-w-storm-bolter"},
    {"id":"auto005e1f55b49","name":"荷鲁斯之乱 千子 阿里曼","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy Source 1/18 ウォーハンマー「ホルスの異端」千子 アゼク アーリマン 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresythousand-sons-ahzek-ahriman"},
    {"id":"autob7e66a0b92d","name":"Infinity 玉京 苍狼蒙古骑兵","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy Source 1/18 『Infinity』玉京 蓝狼 モンゴル 騎兵 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-infinity-yu-jing-blye-wolf-mongol-cavalry"},
    {"id":"autoe8ee25478e4","name":"战锤 40K 帝国之拳 三连长 托尔·加拉顿","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』インペリアルフィスト サード キャプテン トール・ガラドン","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-inperial-fists-third-captain-tor-garadon"},
    {"id":"autod9a2ba0e66b","name":"Infinity Armata-2 Ratnik 重型霰弹枪版","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 暗源 1/18 アルマタ-2 プロジェクト ヘビーショットガン ラトニク","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-armata-2-proyekt-heavy-shotgun-ratnik"},
    {"id":"autof479bfc6641","name":"战锤 40K 圣血天使 圣血卫队 旗手","brand":"暗源 JOYTOY","productType":"成品","aliases":"【セール品】ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ブラッド エンジェルズ サンギナリー ガード サンギナリー エンシェント 塗装済み可動フィギユア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-40k-blood-angels-sanguinary-guard-sanguinary-ancient"},
    {"id":"autob3417072ed9","name":"荷鲁斯之乱 千子 军团执政官 铁骑型终结者装甲","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy Source 1/18 ウォーハンマー「ホルスの異端」千子 カタフラクティ ターミネーター アーマーを着た執政官 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-15-warhammer-the-horus-thousand-sons-legion-praetor-in-cataphractii-terminator-armour"},
    {"id":"autoe0bdd9fa348","name":"暗源 铁魁 双人驾驶机甲 02","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/25 鉄魁 デュアル パイロットメカ02 w/パイロット2体","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-tiekui-mecha-02"},
    {"id":"auto2fee701c7f0","name":"战锤 40K 极限战士 重装多管热熔枪 JT02830","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy 1/18『ウォーハンマー40K』ウルトラマリーンズ ヘビー アーティファクター アーマー レリック マルチメルタ付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoysource-jt-jt-02830-jt-02830-warhammer40k-warhammer40000"}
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
  console.log("[migrate 1800009200] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
