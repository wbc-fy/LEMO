// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"autoebf9215527d","name":"星际争霸 人族幽灵套装 JT05169","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy 1/25 スタークラフト テラン・ゴースト セット 塗装済み可動フィギュア","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt05169-1-25-starcraft-terran-ghost-set"},
    {"id":"auto55ecddb225b","name":"星际争霸 人族陆战队套装 JT05152","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy 1/25 スタークラフト テラン・マリーン セット 塗装済み可動フィギュア","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt05152-1-25-starcraft-terran-marine-set"},
    {"id":"auto4fc26da34f2","name":"战锤40K 卡舍津突击队员 5 榴弹发射器 JT04971","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 カスルキン突撃隊員5 グレネードランチャー付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04971-kasrkin-5-action-figure"},
    {"id":"autoc005ab07901","name":"战锤40K 卡舍津突击队员 3 通讯兵 JT04957","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 カスルキン突撃隊員3 ホットショット・ラスガン＆通信機付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04957-kasrkin-3-action-figure"},
    {"id":"auto8c0108f1108","name":"荷鲁斯之乱 午夜领主 夜猛禽 3 JT04711","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』ナイト・ロード ナイト・ラプター3 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04711-night-raptor-3-action-figure"},
    {"id":"autoa376e401e21","name":"荷鲁斯之乱 午夜领主 夜猛禽 2 JT04704","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』ナイト・ロード ナイト・ラプター2 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04704-night-raptor-2-action-figure"},
    {"id":"auto00ffd70f723","name":"荷鲁斯之乱 午夜领主 夜猛禽 1 JT04698","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』ナイト・ロード ナイト・ラプター1 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04698-night-raptor-1-action-figure"},
    {"id":"autoac17901ebf0","name":"荷鲁斯之乱 午夜领主 夜猛禽猎手长 JT04681","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』ナイト・ロード ナイト・ラプター・ハントマスター 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04681-night-raptor-huntmaster-action-figure"},
    {"id":"autoc9d5ee3f661","name":"荷鲁斯之乱 火蜥蜴 MKVI 战术军团士兵 JT04650","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』サラマンダー MKVI戦術軍団兵 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04650-1-18-warhammer-the-horus-heresy-salamanders-mkvi-tactical-legionary"},
    {"id":"auto8110530949f","name":"荷鲁斯之乱 火蜥蜴 火龙终结者 2 雷锤与风暴盾 JT04636","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』サラマンダー ファイアドレイク・ターミネーター 2 サンダーハンマー＆ドラゴンスケール・ストームシールド付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04636-1-18-warhammer-the-horus-heresy-salamanders-firedrake-terminator-2-with-thunder-hammer-and-dragonscale-storm-shield"},
    {"id":"auto87245127a92","name":"荷鲁斯之乱 荷鲁斯之子 Vheren Ashurhaddon JT03936","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』ホルスの息子たち ヴェレン アシュルハドン 真なる息子たちの主 サーペンティス アックス付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt03936-1-18-warhammer-the-horus-heresy-sons-of-horus-vheren-ashurhaddon-master-of-the-true-sons-with-the-axe-serpentis"},
    {"id":"autoc2578b48f99","name":"荷鲁斯之乱 阿尔法军团 猎头者队长 JT01413","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』アルファ・レギオン ヘッドハンター プライム 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt01413-1-18-warhammer-the-horus-heresy-alpha-legion-headhunter-prime"},
    {"id":"auto7060d62d689","name":"战锤40K 星际战士2 极限战士 Chairon 收藏版 JT01383","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ウルトラマリン ブラザー・チャイロン - コレクターズ版 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-jt01383-warhammer-40k-ultramarines-brother-chairon-collectors-edition"},
    {"id":"auto4be6cb27eac","name":"战锤40K 星际战士2 极限战士 Gadriel 军士 收藏版 JT01376","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』ウルトラマリン 軍曹ガドリエル - コレクターズ版 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-jt01376-warhammer-40k-ultramarines-sergeant-gadriel-collectors-edition"},
    {"id":"auto0caf5453734","name":"暗源 白铁骑兵第九联队 JT3051","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 暗源 1/18 バトル フォー ザ スターズ 悽愴たる遠征軍 白鉄騎兵隊第九連隊 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-jt3051-sorrow-expeditionary-white-iron-cavalry"},
    {"id":"autoa6accde6c46","name":"荷鲁斯之乱 暗鸦守卫 Dark Fury 闪电爪 JT04162","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』レイヴンガード ダークフューリー ライトニングクロー付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04162-1-18-warhammer-the-horus-heresy-raven-guard-dark-fury-with-lightning-claws"},
    {"id":"auto281fe21c9de","name":"荷鲁斯之乱 白色伤疤 秦夏 双刀 JT03622","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ホワイトスカーズ 秦夏 ケシグのマスター 竜尾双剣付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt03622-1-18-warhammer-the-horus-heresywhite-scars-qin-xa-master-of-the-keshig-with-paired-blades-thetails-of-the-dragon"},
    {"id":"auto17b9a4425c8","name":"战锤40K 白色执政官 仲裁者 2 JT6854","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』スペースマリーン ホワイトコンスル インターセッサーズ 2 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/jt6854-warhammer40k-wh40k-40000-dark-source-joy-toy-jt-jt-6854"},
    {"id":"autob8aefab70c3","name":"荷鲁斯之乱 暗鸦守卫 Mor Deythan Shade JT03967","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』レイヴンガード モー デイサン シェード ネメシスボルトライフル付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt03967-1-18-warhammer-the-horus-heresy-raven-guard-mor-deythan-shade-with-nemesis-bolt-rifle"},
    {"id":"autodc95d07b2ba","name":"荷鲁斯之乱 阿尔法军团 Exodus JT01390","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』アルファ・レギオン・エクソダス「千人一体」スナイパーライフルとパワーダガー付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt01390-1-18-warhammer-the-horus-heresy-alpha-legion-exodus-the-one-who-is-many-ith-sniper-rifle-and-power-dagger"},
    {"id":"auto4e2e7ef7f31","name":"荷鲁斯之乱 暗鸦守卫 基因原体 科沃斯·科拉克斯 JT04179","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』レイヴンガード 第19軍団のプライマーク コルヴァス コラックス 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04179-1-18-warhammer-the-horus-heresy-raven-guard-corvus-corax-primarch-of-the-xix-legion"}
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
  console.log("[migrate 1800008800] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
