// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto9374c70d0a2","name":"figma 696 胜利女神 妮姬 阿妮斯 闪耀夏日","brand":"Max Factory","productType":"成品","aliases":"figma 696 Anis: Sparkling Summer (Goddess of Victory: NIKKE)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-696-anis-sparkling-summer-goddess-of-victory-nikke"},
    {"id":"autoa38b28aa907","name":"CD-04 四圣兽 玄武","brand":"藏道模型","productType":"成品","aliases":"蔵道模型 CangDao Model 1/72 CD-04 四聖獣 玄武","scale":"1/72","grade":"other","sourceUrl":"https://77figure.com/products/cangdao-model-cd-04-black-tortoise-xuanwu"},
    {"id":"auto924f129e8a4","name":"figma 桌上美术馆 梵高 向日葵","brand":"FREEing","productType":"成品","aliases":"The Table Museum - figma Sunflowers by Van Gogh Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-sunflowers-by-van-gogh-59986"},
    {"id":"auto0cc535f0641","name":"雷霆特遣队 芭贝拉·红","brand":"大漫匠","productType":"成品","aliases":"AniMester 1/9「雷霆特遣隊」バーベラ・レッド 塗装済み可動フィギュア","scale":"1/9","grade":"other","sourceUrl":"https://77figure.com/products/animester-thunderbolt-squad-barbera-red-1"},
    {"id":"autobbfb4d626bf","name":"figma SP-155 桌上美术馆 达芬奇 蒙娜丽莎","brand":"FREEing","productType":"成品","aliases":"figma SP-155 Mona Lisa by Leonardo da Vinci (The Table Museum)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-sp-155-mona-lisa-by-leonardo-da-vinci-the-table-museum"},
    {"id":"auto96aff91f3f1","name":"figma Little Armory 武装JK F2型 URBEX","brand":"Tomytec","productType":"成品","aliases":"Little Armory - figma Armed JK: Variant F2, Code: URBEX Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-armed-jk-variant-f2-code-urbex-64849"},
    {"id":"autocd87665cf95","name":"S.H.Figuarts 我的英雄学院 黑暗绿谷出久","brand":"万代","productType":"成品","aliases":"My Hero Academia S.H.Figuarts Dark Deku Action Figure","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/my-hero-academia-s-h-figuarts-dark-deku-action-figure"},
    {"id":"auto4a9540ca732","name":"figma Little Armory 武装JK E2型 URBEX","brand":"Tomytec","productType":"成品","aliases":"Little Armory - figma Armed JK: Variant E2, Code: URBEX Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-armed-jk-variant-e2-code-urbex-64848"},
    {"id":"autob59cb8050f2","name":"荷鲁斯之乱 禁军 蔑视者 阿基琉斯无畏","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』レギオ・クストデス コンテンプター・アキラス・ドレッドノート 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-the-horus-heresy-legio-custodes-contemptor-achillus-dreadnought"},
    {"id":"auto7c3310d99e5","name":"figma SP-159b Little Armory 武装JK C2型 URBEX","brand":"Tomytec","productType":"成品","aliases":"figma SP159b Armed JK: Variant C2, Code: URBEX (Little Armory)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-sp159b-armed-jk-variant-c2-code-urbex-little-armory"},
    {"id":"auto1785310a787","name":"figma 367-DX 血源诅咒 猎人 老猎人版","brand":"Good Smile","productType":"成品","aliases":"figma 367-DX Hunter: The Old Hunters Edition (Bloodborne)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-367-dx-hunter-the-old-hunters-edition-bloodborne"},
    {"id":"auto3bd189d3d83","name":"荷鲁斯之乱 千子 蔑视者 奥西隆无畏 自动炮型","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 1/18 『ウォーハンマー ホルスの異端』千子 コンテンター・オシロン ドレッドノート グラヴィス フォース ブレードとグラヴィス オートキャノン 付き 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joy-toy-1-18-warhammer-the-horus-heresy-thousand-sons-contemptor-osiron-dreadnought-with-gravis-force-blade-and-gravis-autocannon"},
    {"id":"autoe6227fad8cb","name":"figma 676 胜利女神 妮姬 普丽瓦蒂","brand":"Max Factory","productType":"成品","aliases":"GODDESS OF VICTORY: NIKKE - figma Privaty Figure","grade":"other","sourceUrl":"https://www.goodsmileus.com/products/figma-privaty-62692"},
    {"id":"autoc3b198ed02e","name":"figma 708 梦想成为魔法少女 Leopard","brand":"Good Smile","productType":"成品","aliases":"figma 708 Leopard (Gushing Over Magical Girls)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-708-leopard-gushing-over-magical-girls"},
    {"id":"auto8373fa91b66","name":"S.H.MonsterArts 哥斯拉 2000","brand":"万代","productType":"成品","aliases":"S.H.MonsterArts Godzilla (2000) (Godzilla vs. Megaguirus)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/s-h-monsterarts-godzilla-2000-godzilla-vs-megaguirus"},
    {"id":"auto00353d6a53f","name":"铁魄 超级机器人大战OG 塞巴斯塔 精灵凭依版","brand":"CCS Toys","productType":"成品","aliases":"CCS Toys スーパーロボット大戦OG: サイバスター 精霊憑依Ver. 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/ccs-toys-super-robot-wars-original-generations-cybuster-spirit-possession-version"},
    {"id":"autoaef912c3179","name":"FiguartsZERO 火影忍者72系列 漩涡鸣人","brand":"万代","productType":"成品","aliases":"FiguartsZERO Naruto Uzumaki (NARUTO 72 Series)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figuartszero-naruto-uzumaki-naruto-72-series"},
    {"id":"autof86c724161f","name":"figma 665 胜利女神 妮姬 神罚 Second Affection","brand":"Max Factory","productType":"成品","aliases":"figma 665 Modernia: Second Affection (Goddess of Victory: NIKKE)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-665-modernia-second-affection-goddess-of-victory-nikke"},
    {"id":"auto31ee64987c9","name":"S.H.Figuarts 全职猎人 尼飞彼多","brand":"万代","productType":"成品","aliases":"Hunter x Hunter S.H.Figuarts Neferpitou Action Figure","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/hunter-x-hunter-s-h-figuarts-neferpitou-action-figure"},
    {"id":"autob8da4d35ee8","name":"figma 628 胜利女神 妮姬 爱丽丝","brand":"Max Factory","productType":"成品","aliases":"figma 628 Alice (Goddess of Victory: NIKKE)","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/figma-628-alice-goddess-of-victory-nikke"},
    {"id":"auto98f23acf20e","name":"变创纪 CT-CHIYOU-05 雷猿与 CT-08 驰狼 双机套装","brand":"藏玩阁","productType":"成品","aliases":"蔵玩閣 Cang-Toys CT-CHIYOU-05雷猿 ＆ CT-08馳狼 二体セット 塗装済み可動フィギュア","grade":"other","sourceUrl":"https://77figure.com/products/cang-toys-ct-chiyou-05-thorgorilla-ct-08-rusirius"},
    {"id":"auto0d750fcc16b","name":"S.H.MonsterArts 王者基多拉 2026版","brand":"万代","productType":"成品","aliases":"Godzilla S.H.MonsterArts King Ghidorah [2026] Action Figure","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/godzilla-s-h-monsterarts-king-ghidorah-2026-action-figure"},
    {"id":"auto367261f6b8e","name":"战星辰 Z-8 Cub 突击机甲","brand":"暗源 JOYTOY","productType":"成品","aliases":"ジョイトイ JoyToy Source 暗源 1/18 戦星辰 サンレジャのならず者 Z-8カブ突撃メカ 塗装済み可動フィギュア","scale":"1/18","grade":"other","sourceUrl":"https://77figure.com/products/joytoysource-the-cult-of-san-reja-z-8cub-assault-mecha"}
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
  console.log("[migrate 1800010100] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
