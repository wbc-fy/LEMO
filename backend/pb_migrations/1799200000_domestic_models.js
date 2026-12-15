/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const kits = app.findCollectionByNameOrId("kits");
  kits.fields.add(new SelectField({name:"productType", maxSelect:1, values:["拼装","成品"]}));
  kits.fields.add(new TextField({name:"extraBarcodes", max:160}));
  kits.fields.add(new TextField({name:"pddGoodsId", max:20, pattern:"^[1-9][0-9]*$"}));
  app.save(kits);
  for (const row of app.findRecordsByFilter("kits", "id ~ 'bandai%' && brand = '万代'", "", 0, 0)) {
    if (!["2316367","2143383","2304000","2583176","2211988","2000728"].includes(row.getString("productNo"))) continue;
    row.set("productType", "拼装");
    app.save(row);
  }
  const domestic = [
    {"id":"cnmodel00000001","grade":"other","name":"红莲 Padma","brand":"核金重构","productType":"成品","scale":"1/9","jan":"6976881810684","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14524374&skuID=16259268","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14524374&skuID=16259268"},
    {"id":"cnmodel00000002","grade":"other","name":"超限斗神 巴特迩","brand":"核金重构","productType":"成品","scale":"1/10","productNo":"PTM-C-005","jan":"6976881810387","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=15010573&skuID=16759079","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=15010573&skuID=16759079"},
    {"id":"cnmodel00000003","grade":"other","name":"王者荣耀 铠 绛天战甲","brand":"核金重构","productType":"拼装","jan":"6976881810806","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=15454028&skuID=17210104","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=15454028&skuID=17210104"},
    {"id":"cnmodel00000004","grade":"other","name":"超限零点 拳击手 巴奇","brand":"和模线","productType":"拼装","scale":"1/10","productNo":"HMX2025006","jan":"6976038440290","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14836279&skuID=16942066","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14836279&skuID=16942066","aliases":"BAKI"},
    {"id":"cnmodel00000005","grade":"other","name":"胜利女神 小红帽","brand":"和模线","productType":"拼装","scale":"1/12","productNo":"HMX2026002","jan":"6976038440412","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14524006&skuID=16258012","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14524006&skuID=16258012"},
    {"id":"cnmodel00000006","grade":"other","name":"永劫无间 岳山 应龙号 典藏版","brand":"和模线","productType":"拼装","scale":"1/15","productNo":"HMX2025001CE","jan":"6976038440221","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14498027&skuID=16748275","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14498027&skuID=16748275"},
    {"id":"cnmodel00000007","grade":"other","name":"永劫无间 岳山 应龙号 通贩版","brand":"和模线","productType":"拼装","scale":"1/15","productNo":"HMX2025001","jan":"6976038440238","sourceUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14498024&skuID=16230075","janUrl":"https://bee.361ding.com/item/itemDetail.htm?itemID=14498024&skuID=16230075"},
    {"id":"cnmodel00000008","grade":"other","name":"突击型锋狼","brand":"酋长大陆","scale":"1/18","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/130970"},
    {"id":"cnmodel00000009","grade":"other","name":"标准型锋狼","brand":"酋长大陆","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/121866"},
    {"id":"cnmodel00000010","grade":"other","name":"哨兵异人","brand":"酋长大陆","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/125563"},
    {"id":"cnmodel00000011","grade":"other","name":"斯塔格 II 式 灰色版","brand":"酋长大陆","scale":"1/144","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/139641"},
    {"id":"cnmodel00000012","grade":"other","name":"斯塔格 II 式 蓝色版","brand":"酋长大陆","scale":"1/144","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/139642"},
    {"id":"cnmodel00000013","grade":"other","name":"玄缄","brand":"核金重构","scale":"1/12","productType":"成品","sourceUrl":"https://www.hpoi.net/hobby/135270"},
    {"id":"cnmodel00000014","grade":"other","name":"亡灵法师 阿努比斯","brand":"核金重构","scale":"1/9","productType":"成品","sourceUrl":"https://www.hpoi.net/hobby/96980"},
    {"id":"cnmodel00000015","grade":"other","name":"王者荣耀 孙尚香 末日机甲","brand":"核金重构","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/87659"},
    {"id":"cnmodel00000016","grade":"other","name":"核心晶者 03号机 轰天号","brand":"核金重构","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/84046"},
    {"id":"cnmodel00000017","grade":"other","name":"超限零点 军用义体 塔斯提尔 TASTIER","brand":"和模线","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/82706"},
    {"id":"cnmodel00000018","grade":"other","name":"超限零点 拳击手 巴奇 曜夜黑","brand":"和模线","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/136960"},
    {"id":"cnmodel00000019","grade":"other","name":"超限零点 孤影","brand":"和模线","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/96982"},
    {"id":"cnmodel00000020","grade":"other","name":"超限零点 泛用型机械犬","brand":"和模线","productType":"拼装","sourceUrl":"https://www.hpoi.net/hobby/82707"},
    {"id":"cnmodel00000021","grade":"other","name":"MNP-XH01 天暴星 琥珀炎黄 白起","brand":"摩动核","productNo":"MNP-XH01","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000022","grade":"other","name":"MNP-XH01E 天暴星 琥珀炎黄 白起（精制版）","brand":"摩动核","productNo":"MNP-XH01E","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000023","grade":"other","name":"MNP-XH02 天速星 玉罗刹 曹仁","brand":"摩动核","productNo":"MNP-XH02","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000024","grade":"other","name":"MNP-XH02CE 天速星 玉罗刹 曹仁（星辰色精制版）","brand":"摩动核","productNo":"MNP-XH02CE","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000025","grade":"other","name":"MNP-XH02E 天速星 玉罗刹 曹仁（精制版）","brand":"摩动核","productNo":"MNP-XH02E","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000026","grade":"other","name":"MNP-XH03 地会星 寒龙子 敖丙","brand":"摩动核","productNo":"MNP-XH03","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000027","grade":"other","name":"MNP-XH03T 地会星 寒龙子 敖丙（彩透版）","brand":"摩动核","productNo":"MNP-XH03T","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000028","grade":"other","name":"MNP-XH03E 地会星 寒龙子 敖丙（精制版）","brand":"摩动核","productNo":"MNP-XH03E","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000029","grade":"other","name":"MNP-XH04 天英星 三坛海会 哪吒","brand":"摩动核","productNo":"MNP-XH04","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000030","grade":"other","name":"MNP-XH07 威远式·剑斗型特装","brand":"摩动核","productNo":"MNP-XH07","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000031","grade":"other","name":"MNP-XH06 威远式·学员机","brand":"摩动核","productNo":"MNP-XH06","productType":"拼装","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNP.html"},
    {"id":"cnmodel00000032","grade":"other","name":"MNQ-XH01 天暴星 琥珀炎黄 白起","brand":"摩动核","productNo":"MNQ-XH01","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000033","grade":"other","name":"MNQ-XH02 天速星 玉罗刹 曹仁","brand":"摩动核","productNo":"MNQ-XH02","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000034","grade":"other","name":"MNQ-XH03 地会星 寒龙子 敖丙","brand":"摩动核","productNo":"MNQ-XH03","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000035","grade":"other","name":"MNQ-XH04 地威星 封刃灵 干将","brand":"摩动核","productNo":"MNQ-XH04","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000036","grade":"other","name":"MNQ-XH05 摇光宫 破军星君 吕布","brand":"摩动核","productNo":"MNQ-XH05","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000037","grade":"other","name":"MNQ-XH05X 摇光宫 破军星君 吕布（豪华版）","brand":"摩动核","productNo":"MNQ-XH05X","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000038","grade":"other","name":"MNQ-XH06 地阔星 花刀将 龙且","brand":"摩动核","productNo":"MNQ-XH06","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000039","grade":"other","name":"MNQ-XH07 地魔星 平天大圣 牛魔王","brand":"摩动核","productNo":"MNQ-XH07","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
    {"id":"cnmodel00000040","grade":"other","name":"MNQ-XH09X 开阳宫 武曲星君 关羽·赤炎火龙驹","brand":"摩动核","productNo":"MNQ-XH09X","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"}
  ];
  for (const data of domestic) {
    const old = app.findRecordsByFilter("kits", "id={:id} || name={:title} || (brand={:brand} && productNo!='' && productNo={:code}) || (jan!='' && jan={:barcode})", "", 1, 0,
      {id:data.id, title:data.name, brand:data.brand, code:data.productNo || "", barcode:data.jan || ""})[0];
    if (old && (old.id !== data.id || old.getString("name") !== data.name)) continue;
    const row = old || new Record(kits);
    for (const key of Object.keys(data)) {
      if (!old || !old.getString(key)) row.set(key,data[key]);
    }
    app.save(row);
  }
}, (app) => {
  // 保留所有已被展柜、作品或改件引用的商品。
  const kits = app.findCollectionByNameOrId("kits");
  for (const name of ["productType","extraBarcodes","pddGoodsId"]) kits.fields.removeByName(name);
  app.save(kits);
});
