/**
 * 改件索引 mock（M0-a，PLAN v2 §5）——离线回落/本地演示用。
 * 远程真实行走 PB id（mod_part_kits 以 PB id 为连接键，见 api/modparts.ts 头注），
 * 与 mock 的 k1/mp1 天然不撞，不做 legacyId 同 id 映射。
 */
import { findUserById } from "./users";
import type { DesignerShop, Kit, ModPart } from "../types";

export const mockKits: Kit[] = [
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
  {"id":"cnmodel00000040","grade":"other","name":"MNQ-XH09X 开阳宫 武曲星君 关羽·赤炎火龙驹","brand":"摩动核","productNo":"MNQ-XH09X","productType":"成品","aliases":"星甲魂将传 MOTOR NUCLEAR","sourceUrl":"https://www.mdhtoy.com/MNQ.html"},
  {"id":"bandai002316367","name":"MG 自由高达 Ver.2.0","brand":"万代","productType":"拼装","grade":"MG","scale":"1/100","machineCode":"ZGMF-X10A","productNo":"2316367","version":"Ver.2.0","englishName":"Freedom Gundam Ver.2.0","aliases":"自由 自由敢达 BANDAI","jan":"4549660048831","releaseDate":"2016-04-29","priceJpy":"5390","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4549660048831000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/624","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-2958-R"},
  {"id":"bandai002143383","name":"RG 自由高达","brand":"万代","productType":"拼装","grade":"RG","scale":"1/144","machineCode":"ZGMF-X10A","productNo":"2143383","version":"通常版","englishName":"Freedom Gundam","aliases":"自由 自由敢达 BANDAI","jan":"4543112716255","releaseDate":"2011-11-19","priceJpy":"3080","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112716255000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/945","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-1435-R"},
  {"id":"bandai002304000","name":"HGCE 自由高达","brand":"万代","productType":"拼装","grade":"HG","scale":"1/144","machineCode":"ZGMF-X10A","productNo":"2304000","version":"HGCE","englishName":"Freedom Gundam","aliases":"自由 自由敢达 BANDAI","jan":"4543112967275","releaseDate":"2015-08-08","priceJpy":"2200","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112967275000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/463","janUrl":"https://shopping.yahoo.co.jp/products/56816422b0"},
  {"id":"bandai002583176","name":"MGEX 强袭自由高达","brand":"万代","productType":"拼装","grade":"MGEX","scale":"1/100","machineCode":"ZGMF-X20A","productNo":"2583176","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4573102633682","releaseDate":"2022-11-19","priceJpy":"17050","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4573102633682000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/646","janUrl":"https://www.sofmap.com/product_detail.aspx?sku=23956390"},
  {"id":"bandai002211988","name":"RG 强袭自由高达","brand":"万代","productType":"拼装","grade":"RG","scale":"1/144","machineCode":"ZGMF-X20A","productNo":"2211988","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4543112851390","releaseDate":"2013-11-21","priceJpy":"3850","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112851390000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/950","janUrl":"https://www.sofmap.com/product_detail.aspx?sku=12172247"},
  {"id":"bandai002000728","name":"MG 强袭自由高达","brand":"万代","productType":"拼装","grade":"MG","scale":"1/100","machineCode":"ZGMF-X20A","productNo":"2000728","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4543112480835","releaseDate":"2006-12-23","priceJpy":"5720","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112480835000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/545","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=GDS-5529A-R"},
  { id: "k1", name: "星空侦察机甲 LM-01", brand: "乐模", grade: "MG", scale: "1/100", intro: "平台样板机体", imageUrl: "/toolbox/lm01-preview.webp", photoCredit: "乐模" },
  { id: "k2", name: "银河守卫 GX-07", brand: "星野工业", grade: "HG", scale: "1/144" },
  { id: "k3", name: "黎明骑士 DK-11", brand: "曜石模型", grade: "RG", scale: "1/144", intro: "梯度演示：高细节档" },
];

/** 仅离线样例使用生成示意图，真实改件只读设计师提供的效果图。 */
function demoPhoto(id: string) {
  const url = "/demo-parts/" + id + ".webp";
  return [{ filename: id + ".webp", url, urlLg: url, urlFull: url }];
}

export const mockModParts: ModPart[] = [
  {
    id: "mp1", authorId: "u1", title: "LM-01 改件头雕·刻线重制",
    intro: "替换式头雕，含两种表情与天线刻线加深", license: "online",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: demoPhoto("mp1"), authorAvatar: findUserById("u1")?.avatar,
    fitText: "星空侦察机甲 LM-01、MG 独角兽",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
  {
    id: "mp2", authorId: "u2", title: "GX-07 肩甲展翼升级件",
    category: "高达/机甲",
    license: "display", kitIds: ["k2", "k3"], effectPhotos: demoPhoto("mp2"), authorAvatar: findUserById("u2")?.avatar,
    authorName: "铁甲马师傅", authorHandle: "iron-ma",
  },
  {
    id: "mp3", authorId: "u1", title: "LM-01 背包推进器改件",
    intro: "双推进器背包设计，金色外壳搭配深灰喷口。", license: "original",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: demoPhoto("mp3"), authorAvatar: findUserById("u1")?.avatar,
    fitText: "LM-01 全系通用",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
];

export const mockShops: DesignerShop[] = [
  { id: "s1", ownerId: "u1", platform: "xianyu", url: "https://www.goofish.com", label: "朱雀流的闲鱼小店" },
  { id: "s2", ownerId: "u1", platform: "taobao", url: "https://www.taobao.com", label: "朱雀流的淘宝店" },
];
