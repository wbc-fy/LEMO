// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto11343739066","name":"荷鲁斯之乱 午夜领主 蔑视者无畏 JT05497","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ナイトロード コンプテンプター・ドレッドノート 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt05497-1-18-warhammer-the-horus-heresy-night-lords-contemptor-dreadnought-with-twin-volkite-culverin-and-gravis-power-fist"},
    {"id":"auto49b12afd084","name":"先祖效应 湖中骑士 兰斯洛特 灰烬骑士限定版","brand":"模寿","productType":"成品","aliases":"Moshow 模寿 1/72 『先祖効応』 湖の騎士 ランスロット 灰の騎士 塗装済み可動フィギュア","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/moshow-1-72-progenitor-effect-lancelot-of-the-lake-ashen-knight"},
    {"id":"auto1bdcd2476de","name":"ROSADO 罗刹 绯狐","brand":"核诚治造","productType":"成品","aliases":"核誠治造 Earnestcore Craft 1/10 羅刹·绯狐 塗装済み可動フィギュア","scale":"1/10","grade":"other","sourceUrl":"https://77figure.com/products/earnestcore-craft-1-10-rosado-sekiko"},
    {"id":"auto9e49f0d7954","name":"超级机器人大战30 究极断空我","brand":"CCS Toys","productType":"成品","aliases":"CCS Toys『スーパーロボット大戦30』究極ダンクーガ 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/ccs-toys-super-robot-war-30-ultimate-dancouga"},
    {"id":"auto1d3df9fc7ff","name":"荷鲁斯之乱 暗鸦守卫 蔑视者无畏 JT04186","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18『ウォーハンマー ホルスの異端』レイヴンガード コンテンプター ドレッドノート グラヴィス オートキャノンとチェーンフィスト付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-jt04186-1-18-warhammer-the-horus-heresy-raven-guard-contemptor-dreadnought-with-gravis-autocannon-and-chainfist"},
    {"id":"autofad359c8c72","name":"御魂使 铸馗 夜巡版 WF限定","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/72 御魂使・鍾馗 WF会場限定版 塗装済み可動フィギュア","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-1-72-soul-master-zhu-kui-wf2026-night-patrol-ver"},
    {"id":"autobed550cbc46","name":"核心晶者 01号机 狱狼","brand":"大漫匠","productType":"成品","aliases":"AniMester 1/72 「核心晶者」01号機 獄狼 塗装済み可動フィギュア","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/animester-1-72-alloy-mecha-machine-01-prison-wolf"},
    {"id":"auto41aeaccf794","name":"ARTIFACT-X 黑盖塔","brand":"CCS Toys","productType":"成品","aliases":"CCS TOYS アーティファクト-X『ゲッターロボ 』ブラックゲッター 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/ccs-toys-artifact-black-getter"},
    {"id":"auto0e4ddc45940","name":"荷鲁斯之乱 白色伤疤 蔑视者无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ホワイトスカーズ コンテンプター・ドレッドノート メルタキャノン＆グラヴィス・パワーフィスト付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-1-18-warhammer-the-horus-heresy-white-scars-contemptor-dreadnought"},
    {"id":"autob30dcd170f4","name":"ROSADO 星花 蔷薇","brand":"核诚治造","productType":"成品","aliases":"核誠治造 Earnestcore Craft 1/10 「ロサ計画ROSADO」 星花•薔薇（スターフラワー・ローズ）塗装済み可動フィギュア","scale":"1/10","grade":"other","sourceUrl":"https://77figure.com/products/earnestcore-craft-rosa-project-starflower-rose"},
    {"id":"auto9d27d2920b3","name":"核心晶者 02号机 战狼 Mega形态","brand":"大漫匠","productType":"成品","aliases":"AniMester×核金重構「核心晶者」2号機－戦狼 メガフォーム 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/animester-alloy-mecha-fight-wolf-mega-form"},
    {"id":"auto93f5f5230fa","name":"荷鲁斯之乱 阿尔法军团 蔑视者无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』アルファ・リージョン コンテンプター・ドレッドノート グラヴィス・プラズマ・キャノン付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-alpha-legion-contemptor-dreadnought-with-gravis-plasma-cannon"},
    {"id":"auto26a659631cf","name":"索斯机械兽 × 机动警察 英格拉姆 Mark III","brand":"模寿","productType":"成品","aliases":"Moshow 模寿 ゾイド×パトレイバー イングラム MARK-III 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/moshow-ingram-mark-iii-action-figure"},
    {"id":"autoa3f0ad388f5","name":"CD-08 影域众 螯刹","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 天未 CD-08「影蜮衆」螯刹 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-08-scorpion"},
    {"id":"autoe5ddf0e265d","name":"铁魄 超级机器人大战OG 古铁","brand":"CCS Toys","productType":"成品","aliases":"CCS TOYS 鉄魄（MORTAL MIND）スーパーロボット大戦OG アルトアイゼン 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/ccs-toys-mortal-mind-super-robot-war-alteisen"},
    {"id":"autoffaaaa1a731","name":"铁魄 飞跃巅峰 钢巴斯塔","brand":"CCS Toys","productType":"成品","aliases":"CCS TOYS 鉄魄（MORTAL MIND）ガンバスター 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/ccs-toys-gun-buster"},
    {"id":"auto226d2bdf5eb","name":"荷鲁斯之乱 禁军 蔑视者 加拉图斯无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』レギオ・クストデス コンテンプター・ガラトゥス・ドレッドノート 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-legio-custodes-contemptor-galatus-dreadnought"},
    {"id":"auto3f2ce47afd0","name":"至臻级 武成侯全装备型 2025 WF限定版","brand":"模寿","productType":"成品","aliases":"MoShow Ultimate 武成侯 2025WF 限定版 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/moshow-ultimate-wu-chenghou-2025wf-limited-edition"},
    {"id":"auto614c88c531c","name":"荷鲁斯之乱 太空野狼 蔑视者无畏 JT9961","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』スペース ウルブズ コンテンプター ドレッドノート グラビス ボルト キャノン付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-space-wolves-contemptor-dreadnought-with-gravis-bolt-cannon"},
    {"id":"auto0fb12d9c4bb","name":"CD-RK-01 皇家骑士团 特里斯坦","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/100 CD-RK-01 ロイヤル ナイツ トリスタン 塗装済み可動フィギュア","scale":"1/100","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-1-100-royal-knights-tristan"},
    {"id":"autod0c6ea2938c","name":"荷鲁斯之乱 荷鲁斯之子 蔑视者无畏 自动炮型","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ホルスの息子たち コンテンプター ドレッドノート グラビス オートキャノン付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-sons-of-horus-contemptor-dreadnought-with-gravis-autocannon"},
    {"id":"auto518c9efc6bb","name":"荷鲁斯之乱 圣血天使 蔑视者 焚天型无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』ブラッド エンジェル コンテンプター インカエンディウス ドレッドノート 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-blood-angels-contemptor-incaendius-dreadnought"},
    {"id":"autocb3ac244c34","name":"战锤40K 机械修会 卡斯特兰机器人 火焰喷射器型","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』機械修会 カステランロボット 火炎放射器付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-adeptus-mechanicus-kastelan-robot"},
    {"id":"autod7c5817eb2f","name":"王者荣耀 孙悟空 Excellent Class","brand":"模寿","productType":"成品","aliases":"Moshow 模寿 『王者栄耀』Excellent Class 孫悟空 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/moshow-progenitor-effect-excellent-class-honor-of-kings-sun-wukong"},
    {"id":"auto3c0c102c04b","name":"CD-TG03 天辰","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/100 CD-TG03 天辰 塗装済み可動フィギュア","scale":"1/100","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-tg03-tianchen"},
    {"id":"auto168c32650cd","name":"暗源战神 86-II 04 重火力防御机甲","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/25 「暗源戦神」86-II 04 重火力防御メカ 塗装済み可動フィギュア","scale":"1/25","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-25-dark-source-god-of-war-86-ii-04-heavy-firepower-defense-mech"},
    {"id":"auto9be56db95f7","name":"荷鲁斯之乱 帝国之拳 蔑视者无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー：ホルスの大逆』インペリアルフィスト コンテンプレーター・ドレッドノート 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-warhammer-40k-the-horus-heresy-imperial-fists-contemptor-dreadnought"}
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
  console.log("[migrate 1800009700] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
