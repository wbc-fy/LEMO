// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto0c6e1abdc6d","name":"拳皇 98 UM 龙虎队 坂崎百合","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy 1/18 SNK KOF'98UM 龍虎の拳チーム ユリ・サカザキ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-1-18-snk-kof98um-art-of-fighting-team-yuri-sakazaki"},
    {"id":"autodd8eddf6637","name":"拳皇 98 UM 龙虎队 罗伯特·加西亚","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy 1/18 SNK KOF'98UM 龍虎の拳チーム ロバート・ガルシア 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-1-18-snk-kof98um-art-of-fighting-team-robert-garcia"},
    {"id":"autoc762564c2d5","name":"拳皇 98 UM 龙虎队 坂崎良","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy 1/18 SNK KOF'98UM 龍虎の拳チーム リョウ・サカザキ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-1-18-snk-kof98um-art-of-fighting-team-ryo-sakazaki"},
    {"id":"auto91f7f3049e0","name":"荷鲁斯之乱 千子 基因原体 赤红马格努斯","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy Source 1/18 ウォーハンマー「ホルスの異端」千子 マグナス ザ レッド 第15軍団の総長 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-15-warhammer-the-horus-heresythousand-sons-magnus-the-red-primarch-of-the-xvth-legion"},
    {"id":"autobbfcbdf4292","name":"战锤40K 极限战士 终结者军士 Bellan","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ウルトラマリン ターミネーター サージャント ベラン 塗装済みフィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-ultramarines-terminators-sergean-bellan"},
    {"id":"auto966ff6645eb","name":"战锤40K 极限战士 终结者 Andrus","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ウルトラマリン ターミネーター アンドルス兄弟 塗装済みフィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-ultramarines-terminators-brother-andrus"},
    {"id":"auto58cdc45db97","name":"Infinity 阿里阿德纳 坦克猎手 2","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『Infinity』  アリアドナ タンクハンター レジメント 2","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-infinity-1-18-ariadna-tankhunter-regiment-2"},
    {"id":"auto414495bcac3","name":"Infinity 阿里阿德纳 坦克猎手 1","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『Infinity』 アリアドナ タンクハンター レジメント 1","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-infinity-1-18-ariadna-tankhunter-regiment-1"},
    {"id":"auto6032abaff70","name":"Iron Wrecker 09","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/25 アイアンレッカー 09 追跡型メカ w/パイロット","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-iron-wrecker-09"},
    {"id":"auto64bcf5e7a42","name":"Infinity 掠夺者游骑兵 1","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 暗源 1/18 『Infinity』 アルマタ-2 プロジェクト マローダーズ レンジャー1号","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-armata-2-proyekt-marauders-ranger-unit-1"},
    {"id":"autoddd865d1c0d","name":"战锤40K 战斗修女 圣女战甲 Aedita","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』アデプタ ソロリタス パラゴン ウォースーツ シスター エディタ","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-adepta-sororitas-paragon-warsuit-sister-aedita"},
    {"id":"auto1d95b8f3bdc","name":"暗源江湖 太常教剑圣 公孙傲","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 「暗源江湖」太常教の剣聖 公孫傲","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-dark-source-jianghu-blademaster-of-taichang-sect-ao-gongsun"},
    {"id":"autof6dedd4a23b","name":"暗源江湖 太常教 贺虚山","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 「暗源江湖」太常教賀虛山","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-dark-source-jianghu-taichang-sect-xushan-he"},
    {"id":"autofe635eacd17","name":"暗源江湖 太常教教主 霍鼎昌","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 「暗源江湖」太常教の宗主 霍鼎昌","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-dark-source-jianghu-chief-of-taichang-sect-dingchang-huo"},
    {"id":"auto65fd1988793","name":"暗源江湖 赵凯","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 「暗源江湖」皇太子趙凱","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-dark-source-jianghu-crown-prince-of-king-jing-kai-zhao"},
    {"id":"autod9b0591688b","name":"铁魁 双人驾驶机甲","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 暗源 1/25 鉄魁 デュアル パイロット メカ","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-tiekui-dual-pilot-mecha"},
    {"id":"auto0dd0dc04346","name":"战锤40K 极限战士 技术军士 Tybestis","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイト JoyToy Source 暗源 1/18 ウォーハンマー40K Warhammer40K ウルトラマリーンテクマリンブラザー タイベティス 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-ultramarines-primaris-techmarine-brother-tybestis"},
    {"id":"auto76aaab48529","name":"荷鲁斯之乱 千子 Magistus Amon","brand":"暗源 JOYTOY","productType":"成品","aliases":"JoyToy Source 1/18 ウォーハンマー「ホルスの異端」千子  マギストス アモ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresythousand-sons-magistus-amon"},
    {"id":"auto6d01d74eccc","name":"荷鲁斯之乱 荷鲁斯之子 塔耳塔洛斯终结者军士","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ホルスの息子たち タルタロス ターミネーター 分隊軍曹 ヴォルカイト チャージャーとパワー ソード付き塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-sons-of-horus-tartaros-terminator-squad-sergeant"},
    {"id":"auto9cd967fed48","name":"战锤40K 暗黑天使 仲裁者 Nadael","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ダークエンジェル インターセッサー ナダエル 兄弟","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-dark-angels-intercessors-brother-nadael"},
    {"id":"auto17ba3c32a76","name":"战锤40K 暗黑天使 仲裁者军士 Rakiel","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ダークエンジェル インターセッサー サージャント ラキエル","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-dark-angels-intercessors-sergeant-rakiel"},
    {"id":"autoe7f2bc24598","name":"战锤40K 暗黑天使 仲裁者 Ashar","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ダークエンジェル インターセッサー アシャール 兄弟","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-dark-angels-intercessors-brother-asharr"},
    {"id":"autoc0913a2132f","name":"战锤40K 暗黑天使 仲裁者军士 Caslan","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ダークエンジェル インターセッサー サージャント カスラン","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-dark-angels-intercessors-sergeant-caslan"},
    {"id":"autod431d9bbc40","name":"战锤40K 太空死灵 索泰克王朝 不朽者 特斯拉卡宾枪","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ネクロン ソーテック 王朝 テスラ カービンで不滅","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-necrons-sautekh-dynasty-immortal-with-tesla-carbine"},
    {"id":"auto0f8033fa277","name":"战锤40K 太空死灵 索泰克王朝 不朽者 高斯爆能枪","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ネクロン ソーテック 王朝 ガウスブラスターで不滅","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-necrons-sautekh-dynasty-immortal-with-gauss-blaster"},
    {"id":"autoe54f7248174","name":"战锤40K 暗鸦守卫 仲裁者 Colvane","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』レイヴン ガード インターセッサー ブラザー コルベイン塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-raven-guard-intercessors-brother-colvane"},
    {"id":"autoa74c003b967","name":"战锤40K 暗鸦守卫 仲裁者 Nax","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』レイヴン ガード インターセッサー ブラザー ナックス塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-raven-guard-intercessors-brother-nax"},
    {"id":"auto87b14ad9524","name":"战锤40K 暗鸦守卫 仲裁者军士 Ashan","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』レイヴン ガード インターセッサー サージャント アシャン塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-raven-guard-intercessors-sergeant-ashan"}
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
  console.log("[migrate 1800009000] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
