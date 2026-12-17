// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto0010debeb30","name":"超动骑兵 阿克塔恩 白色版","brand":"酋长大陆","productType":"拼装","aliases":"酋長大陸 1/144 超動騎兵 アクタイン 白いVer. プラモデル","scale":"1/144","grade":"other","sourceUrl":"https://77figure.com/products/sheik-mainland-1-144-hyper-action-trooper-arctarn-white-model-kit"},
    {"id":"auto3b141d19cfa","name":"超动骑兵 轰魔 黑色版","brand":"酋长大陆","productType":"拼装","aliases":"1/144 Ultra Action Trooper Series HOMER (Black Version) Model Kit","scale":"1/144","grade":"other","sourceUrl":"https://www.gundamplanet.com/products/1-144-ultra-action-trooper-series-homer-black-version-model-kit"},
    {"id":"auto7cf22a50ab8","name":"守护降临 十二神将 禁卫猛牛 巴弗力翁","brand":"和模线","productType":"拼装","aliases":"和模線×太乙動漫 1/100「守護降臨-十二神将」禁衛猛牛 バファリオン プラモデル","scale":"1/100","grade":"other","sourceUrl":"https://77figure.com/products/forging-soul-zodiac-guardian-baffarion"},
    {"id":"auto0d1641e2270","name":"徐悲鸿 机械奔马 玄龙驰墨 白色版","brand":"模寿","productType":"拼装","aliases":"Moshow & 徐悲鴻 機械奔馬 玄龍馳墨 白いVer. プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/moshow-xubeihong-mechanical-horse-alloy-frame-model-kit-white-version"},
    {"id":"autof7208c2978b","name":"MNP-XH03WA 地会星 寒龙子 敖丙 威武色版","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH03WA 敖丙 威武色Ver. プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh03wa-ao-bing-valiant-color-version-model-kit"},
    {"id":"autoc5646064bc3","name":"星甲魂将传 赵云 威武版","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear 天佑星-龍胆虎将-趙雲 威武Ver. プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh05w-zhao-yun-valiant-version-model-kit"},
    {"id":"auto464f70709b2","name":"星甲魂将传 地幽星 舞阳冢虎 司马懿","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear 地幽星・舞陽家虎・司馬懿 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh24-sima-yi-model-kit"},
    {"id":"auto8dd3e2b278b","name":"MNP-XH15R 赤焰火龙驹","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH15R 赤焔火龍駒 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-chiyan-huolongju-model-kit"},
    {"id":"auto6caa11e1bbc","name":"MNP-XH15C 摇光宫 破军星君 吕布 星辰色版","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH15C 呂布 星辰色版 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-lu-bu-starry-color-version-model-kit"},
    {"id":"autob999355dffe","name":"赤热五星 六五式 戟虎Ⅱ型 突击型 丛林迷彩版","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear 六五式・戟虎II型 突撃型 ジャングル迷彩Ver. プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-jihu2-jcv-type-65-jihu-ii-assault-jungle-camouflage-model-kit"},
    {"id":"auto79df58d0fd1","name":"MNP-XH19 天魁星 武穆神鹏 岳飞","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH19 天魁星 武穆神鵬 岳飛 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh19-yue-fei-model-kit"},
    {"id":"auto8dca670d264","name":"YR-04 Fire Lord 粒子觉醒武装版","brand":"SNAA","productType":"拼装","aliases":"1:100 Firelord Particle Awakening Armament Version Model Kit","scale":"1/100","grade":"other","sourceUrl":"https://inshobby.com/products/1-100-firelord-particle-awakening-armament-version-model-kit"},
    {"id":"auto8216fe5caa2","name":"MNP-XH16 地猛星 逐虎恶来 典韦","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-XH16 地猛星-逐虎悪来-典韋 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-xh16-dian-wei-model-kit"},
    {"id":"autoa7b6db2288c","name":"MNP-CR02A 六五式 戟虎Ⅱ型 突击型","brand":"摩动核","productType":"拼装","aliases":"摩動核 Motor Nuclear MNP-CR02A 六五式・戟虎II型 突撃型 プラモデル","grade":"other","sourceUrl":"https://77figure.com/products/motor-nuclear-mnp-cr02a-type-65-jihu-ii-assault-ver-model-kit"},
    {"id":"auto59e77465434","name":"SC-003 圆桌骑士 灵皇守护者 高文","brand":"SNAA","productType":"拼装","aliases":"SNAA Model BE 1/144 SC-003「円卓の騎士」霊皇の守護者・高文（GAWIN） プラモデル","scale":"1/144","grade":"other","sourceUrl":"https://77figure.com/products/snaa-model-be-1-144-the-round-table-knights-gods-guardian-gawain-model-kit"},
    {"id":"autobc6b79e1d50","name":"30MS SIS-Hc106k Belveria-Berys Feroce Form","brand":"万代","productType":"拼装","aliases":"30 Minutes Sisters SIS-Hc106k Belveria-Berys (Feroce Form) Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/30ms-sis-hc106k-belveria-berysferoce-form"},
    {"id":"auto316fbb6717c","name":"30MS 偶像大师 闪耀色彩 芹泽朝日","brand":"万代","productType":"拼装","aliases":"The Idolmaster Shiny Colors 30 Minutes Sisters Asahi Serizawa Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/the-idolmaster-shiny-colors-30-minutes-sisters-asahi-serizawa-model-kit"},
    {"id":"auto8952f01861c","name":"30MS SIS-K00 Micolulu Color B","brand":"万代","productType":"拼装","aliases":"30 Minutes Sisters #20 SIS-K00 Mikolulu (Color B) Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/30-minute-sisters-sis-k00-micolulu-color-b"},
    {"id":"auto03e7d749f73","name":"30MS 偶像大师 闪耀色彩 和泉爱依","brand":"万代","productType":"拼装","aliases":"The Idolmaster Shiny Colors 30 Minutes Sisters Mei Izumi Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/the-idolmaster-shiny-colors-30-minutes-sisters-mei-izumi-model-kit"},
    {"id":"autoa63cb587ff0","name":"30MS 偶像大师 闪耀色彩 小宫果穗","brand":"万代","productType":"拼装","aliases":"The Idolmaster Shiny Colors 30 Minutes Sisters Kaho Komiya Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/the-idolmaster-shiny-colors-30-minutes-sisters-kaho-komiya-model-kit"},
    {"id":"autof49091ee031","name":"30MS SIS-R00 Reperila Color B","brand":"万代","productType":"拼装","aliases":"30 Minutes Sisters SIS-R00 Reperila (Color B) Model Kit","grade":"other","sourceUrl":"https://www.usagundamstore.com/products/30-minutes-sisters-sis-r00-reperila-color-b-model-kit"},
    {"id":"auto52ab75e414e","name":"HG 1/144 高达00潜行者 ARC","brand":"万代","productType":"拼装","aliases":"HG 1/144 GUNDAM 00 DIVER ARC","scale":"1/144","grade":"HG","sourceUrl":"https://g2bgundamstore.com/products/hg-1-144-gundam-00-diver-arc"},
    {"id":"auto8f3867a8e5e","name":"HG 1/144 神燃烧高达","brand":"万代","productType":"拼装","aliases":"HG 1/144 SHIN BURNING GUNDAM","scale":"1/144","grade":"HG","sourceUrl":"https://g2bgundamstore.com/products/hg-1-144-shin-burning-gundam"},
    {"id":"autod2c3b1bf653","name":"PG 1/60 RX-0 独角兽高达","brand":"万代","productType":"拼装","aliases":"PG RX-0 Unicorn Gundam","scale":"1/60","grade":"PG","sourceUrl":"https://g2bgundamstore.com/products/pg-rx-0-unicorn-gundam"},
    {"id":"autod41fcdde2f5","name":"MG 1/100 炮击型扎古勇士 露娜玛丽亚专用","brand":"万代","productType":"拼装","aliases":"MG 1/100 GUNNER ZAKU WARRIOR (LUNAMARIA HAWKE CUSTOM)","scale":"1/100","grade":"MG","sourceUrl":"https://g2bgundamstore.com/products/mg-1-100-gunner-zaku-warrior-lunamaria-hawke-custom"},
    {"id":"auto3e990cc7bc2","name":"MG 1/100 德天使高达","brand":"万代","productType":"拼装","aliases":"MG 1/100 GUNDAM VIRTUE","scale":"1/100","grade":"MG","sourceUrl":"https://g2bgundamstore.com/products/mg-1-100-gundam-virtue"},
    {"id":"auto3508b87fdcf","name":"30MS Tiasha Dahlia Wear Color B","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #19 Tiasha (Dahlia Wear) [Color B] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-19-tiasha-dahlia-wear-color-b-model-kit"},
    {"id":"auto9d08776f558","name":"30MS SIS-V00 Rydira Color A","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #18 SIS-V00 Rydira [Color A] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-18-sis-v00-rydira-color-a-model-kit"},
    {"id":"autodb5cb3b4a85","name":"30MS SIS-Y00 Shuremi Color B","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS SIS-Y00 Shuremi [Color B] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-sis-y00-shuremi-color-b-model-kit"},
    {"id":"auto25af53a9816","name":"30MS SIS-H00 Sestieh Color C","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #16 SIS-H00 Sestieh [Color C] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-16-sis-h00-sestieh-color-c-model-kit"},
    {"id":"auto84f2875b1ac","name":"30MS 偶像大师 闪耀色彩 黛冬优子","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters THE iDOLMASTER Shiny Color Fuyuko Mayuzumi Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-the-idolmaster-shiny-color-fuyuko-mayuzumi-model-kit"},
    {"id":"auto6913d7a33fa","name":"30MS Rishetta Freesia Wear Color A","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #14 Rishetta (Freesia Wear) [Color A] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-rishetta-freesia-wear-color-a-model-kit"},
    {"id":"auto1ef4a2b509c","name":"30MS 偶像大师 闪耀色彩 月冈恋钟","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters THE iDOLMASTER Shiny Color Kogane Tsukioka Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-the-idolmaster-shiny-color-kogane-tsukioka-model-kit"},
    {"id":"auto4468d0294a8","name":"30MS SIS-F00 Yufia Color A","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #13 SIS-F00 Yufia (Color A) Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-sis-f00-yufia-color-a-model-kit"},
    {"id":"autocec5ee3be83","name":"30MS SIS-Dc88w Eliene-Elierica Elegante Form","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS #12 SIS-Dc88w Eliene-Elierica (Elegante Form) Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-sis-dc88w-eliene-elierica-elegante-form-model-kit"},
    {"id":"autoe35aae89988","name":"30MS 偶像大师 闪耀色彩 大崎甘奈","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters THE iDOLMASTER Shiny Color Amana Osaki Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-the-idolmaster-shiny-color-amana-osaki-model-kit"},
    {"id":"auto006121de61f","name":"30MS SIS-D00 Neverlia Color A","brand":"万代","productType":"拼装","aliases":"Bandai 30 Minutes Sisters 30MS SIS-D00 Neverlia [Color A] Model Kit","grade":"other","sourceUrl":"https://www.gunplastyle.com/products/bandai-30-minutes-sisters-30ms-sis-d00-neverlia-color-a-model-kit"}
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
  console.log("[migrate 1800010400] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
