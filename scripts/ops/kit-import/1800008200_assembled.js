// 发布后单独执行的型号事实导入。既有型号保留，不更新用户数据。
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  const products = [
    {"id":"auto592770537ac","name":"装甲核心 1/72 白色闪光与 V.O.B 套装","brand":"寿屋","grade":"other","productType":"拼装","aliases":"4934054056057 Kotobukiya 1/72 Lineark White-Glint & V.O.B Set Model Kit","scale":"1/72","sourceUrl":"https://www.gunplastyle.com/products/kotobukiya-1-72-lineark-white-glint-v-o-b-set-model-kit"},
    {"id":"auto08c75a03696","name":"HG 1/72 境界战机 Aaronrhino 格雷迪专用机","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102662903 Bandai HG 1/72 Aaronrhino (Grady Exclusive) Model Kit","scale":"1/72","sourceUrl":"https://www.gunplastyle.com/products/bandai-hg-1-72-aaronrhino-grady-exclusive-model-kit"},
    {"id":"auto764d75feca5","name":"RG 1/144 全装甲独角兽高达","brand":"万代","grade":"RG","productType":"拼装","aliases":"4573102555861 Bandai RG #30 1/144 Full Armor Unicorn Gundam Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-full-armor-unicorn-gundam-model-kit"},
    {"id":"autodcedd987319","name":"RG 1/144 ν高达 RX-93","brand":"万代","grade":"RG","productType":"拼装","aliases":"4573102578426 Bandai RG #32 1/144 RX-93 Nu Gundam Model Kit","scale":"1/144","sourceUrl":"https://www.gunplastyle.com/products/bandai-rg-1-144-rx-93-nu-gundam-model-kit"},
    {"id":"autobfbf1d1e430","name":"HG 1/100 VF-31C 齐格飞 米拉洁专用机","brand":"万代","grade":"HG","productType":"拼装","aliases":"4573102691682 1/100 HG VF-31C Siegfried (Mirage Farina Jenius Use)","scale":"1/100","sourceUrl":"https://www.gundamplanet.com/products/1-100-hg-vf-31c-siegfried-mirage-farina-jenius-use"},
    {"id":"auto659f43bac76","name":"1/100 YR-04 Firelord Mirage Flame 版","brand":"SNAA","grade":"other","productType":"拼装","aliases":"6977131250076 1/100 YR-04 Firelord Mirage Flame Ver. Model Kit","scale":"1/100","sourceUrl":"https://www.gundamplanet.com/products/1-100-yr-04-firelord-mirage-flame-ver-model-kit"},
    {"id":"autodf419683cc1","name":"MG 1/100 真武者高达","brand":"万代","grade":"MG","productType":"拼装","aliases":"4573102628404 Bandai MG 1/100 Shin Musha Gundam Model Kit","scale":"1/100","sourceUrl":"https://www.gunplastyle.com/products/bandai-mg-1-100-shin-musha-gundam-model-kit"},
    {"id":"auto0454cac03a4","name":"MG 1/100 真武者高达 BHCPDII 限定色","brand":"万代","grade":"MG","productType":"拼装","aliases":"4580886841332 Bandai MG 1/100 Shin Musha Gundam [BHCPDII Color] Limited Gunpla","scale":"1/100","sourceUrl":"https://japan-figure.com/products/bandai-mg-1-100-shin-musha-gundam-bhcpdii-color-limited-gunpla-kit"},
    {"id":"autoac54fe96c28","name":"HG 1/100 空中霸王高达 爆裂型","brand":"万代","grade":"HG","productType":"拼装","aliases":"4902425550206 HG 1/100 Gundam Airmaster Burst","scale":"1/100","sourceUrl":"https://www.gundamplanet.com/products/hg-1-100-gundam-airmaster-burst"}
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
  console.log("[migrate 1800008200] 新增型号 " + added + "，跳过 " + (products.length - added));
}, () => {
  // 可能已有展柜、改件或笔记引用，回退时不删除商品。
});
