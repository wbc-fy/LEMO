// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto357da18e050","name":"战锤40K 阿尔法军团 混沌领主 JT05053","brand":"暗源 JOYTOY","grade":"other","productType":"成品","aliases":"【品切れ】ジョイトイ JoyToy Source 1/18『ウォーハンマー40K』アルファ・レギオン ケイオス・ロード プラズマピストル＆アキュルスト・ウェポン付き 塗装済み可動フィギュア","scale":"1/18","sourceUrl":"https://77figure.com/products/joytoy-source-1-18-warhammer-40k-alpha-legion-chaos-lord-jt05053"},
    {"id":"auto0bd678234e5","name":"战锤40K 星际战士2 圣血天使老兵 JT05305","brand":"暗源 JOYTOY","grade":"other","productType":"成品","aliases":"【品切れ】ジョイトイ JoyToy Source 1/18 『ウォーハンマー40K』 ゲーム版 ブラッドエンジェル ベテラン ボルトライフル、チェーンソード、ボルトピストル＆プラズマピストル付き 塗装済み可動フィギュア","scale":"1/18","sourceUrl":"https://77figure.com/products/joytoy-jt05305-1-18-warhammer-40k-blood-angels-veteran"},
    {"id":"autod5aa7a8f0a5","name":"figma 707 Stocking 天使版","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4570232591790 figma 707 Stocking: Angel Ver. (New PANTY & STOCKING with GARTERBELT)","sourceUrl":"https://www.gundamplanet.com/products/figma-707-stocking-angel-ver-new-panty-stocking-with-garterbelt"},
    {"id":"auto807d86f61a9","name":"figma 706 Panty 天使版","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4570232591783 figma 706 Panty: Angel Ver. (New PANTY & STOCKING with GARTERBELT)","sourceUrl":"https://www.gundamplanet.com/products/figma-706-panty-angel-ver-new-panty-stocking-with-garterbelt"},
    {"id":"auto10790dab3d1","name":"figma 706・707 Panty 与 Stocking 天使版套装","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4570232592681 figma 706・707 Panty & Stocking: Angel Ver. Set (New PANTY & STOCKING with GARTERBELT)","sourceUrl":"https://www.gundamplanet.com/products/figma-706-707-panty-stocking-angel-ver-set-new-panty-stocking-with-garterbelt"},
    {"id":"auto06f27f81bdc","name":"figma 679 雪之下雪乃","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4580828673342 figma 679 Yukino Yukinoshita (My Teen Romantic Comedy SNAFU)","sourceUrl":"https://www.gundamplanet.com/products/figma-679-yukino-yukinoshita-my-teen-romantic-comedy-snafu"},
    {"id":"auto7bf88e09fd4","name":"figma 663 哈迪斯 扎格列欧斯","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4580828662162 figma 663 Zagreus (Hades)","sourceUrl":"https://www.gundamplanet.com/products/figma-663-zagreus-hades"},
    {"id":"autobe3264e4e12","name":"figma 661 葬送的芙莉莲 辛美尔","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4580828660861 figma Himmel (Frieren: Beyond Journey's End)","sourceUrl":"https://www.gundamplanet.com/products/figma-himmel-frieren-beyond-journeys-end"},
    {"id":"auto5dbed117a00","name":"figma 652 迷宫饭 齐尔查克","brand":"Max Factory","grade":"other","productType":"成品","aliases":"4545784069936 figma 652 Chilchuck (Delicious in Dungeon)","sourceUrl":"https://www.gundamplanet.com/products/figma-653-chilchuck-delicious-in-dungeon"},
    {"id":"auto87491d97994","name":"figma 659 主播女孩重度依赖 超天酱","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4571697189171 figma 659 OMGkawaiiAngel (Needy Streamer Overload)","sourceUrl":"https://www.gundamplanet.com/products/figma-659-omgkawaiiangel-needy-streamer-overload"},
    {"id":"autoc36be81bc19","name":"figma 653 Fate 阿尔托莉雅·卡斯特","brand":"Max Factory","grade":"other","productType":"成品","aliases":"4545784069967 figma 653 Caster/Altria Caster (Fate Series)","sourceUrl":"https://www.gundamplanet.com/products/figma-653-caster-altria-caster-fate-series"},
    {"id":"auto835bb1732c1","name":"figma 670 Fate 伊莉雅丝菲尔","brand":"Good Smile","grade":"other","productType":"成品","aliases":"4580828664326 figma 670 Illyasviel von Einzbern (Fate Series)","sourceUrl":"https://www.gundamplanet.com/products/figma-670-illyasviel-von-einzbern-fate-series"},
    {"id":"autoabfc72fadda","name":"S.H.Figuarts 乱马1/2 早乙女乱马 女版","brand":"万代","grade":"other","productType":"成品","aliases":"4573102687326 Ranma 1/2 S.H.Figuarts Ranma Saotome (Female Ver.) Action Figure","sourceUrl":"https://www.usagundamstore.com/products/ranma-1-2-s-h-figuarts-ranma-saotome-female-ver-action-figure"}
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
  console.log("[migrate 1800008500] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
