/**
 * 改件索引 mock（M0-a，PLAN v2 §5）——离线回落/本地演示用。
 * 远程真实行走 PB id（mod_part_kits 以 PB id 为连接键，见 api/modparts.ts 头注），
 * 与 mock 的 k1/mp1 天然不撞，不做 legacyId 同 id 映射。
 */
import type { DesignerShop, Kit, ModPart } from "../types";

export const mockKits: Kit[] = [
  {"id":"bandai002316367","name":"MG 自由高达 Ver.2.0","brand":"万代","grade":"MG","scale":"1/100","machineCode":"ZGMF-X10A","productNo":"2316367","version":"Ver.2.0","englishName":"Freedom Gundam Ver.2.0","aliases":"自由 自由敢达 BANDAI","jan":"4549660048831","releaseDate":"2016-04-29","priceJpy":"5390","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4549660048831000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/624","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-2958-R"},
  {"id":"bandai002143383","name":"RG 自由高达","brand":"万代","grade":"RG","scale":"1/144","machineCode":"ZGMF-X10A","productNo":"2143383","version":"通常版","englishName":"Freedom Gundam","aliases":"自由 自由敢达 BANDAI","jan":"4543112716255","releaseDate":"2011-11-19","priceJpy":"3080","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112716255000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/945","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-1435-R"},
  {"id":"bandai002304000","name":"HGCE 自由高达","brand":"万代","grade":"HG","scale":"1/144","machineCode":"ZGMF-X10A","productNo":"2304000","version":"HGCE","englishName":"Freedom Gundam","aliases":"自由 自由敢达 BANDAI","jan":"4543112967275","releaseDate":"2015-08-08","priceJpy":"2200","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112967275000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/463","janUrl":"https://shopping.yahoo.co.jp/products/56816422b0"},
  {"id":"bandai002583176","name":"MGEX 强袭自由高达","brand":"万代","grade":"MGEX","scale":"1/100","machineCode":"ZGMF-X20A","productNo":"2583176","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4573102633682","releaseDate":"2022-11-19","priceJpy":"17050","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4573102633682000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/646","janUrl":"https://www.sofmap.com/product_detail.aspx?sku=23956390"},
  {"id":"bandai002211988","name":"RG 强袭自由高达","brand":"万代","grade":"RG","scale":"1/144","machineCode":"ZGMF-X20A","productNo":"2211988","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4543112851390","releaseDate":"2013-11-21","priceJpy":"3850","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112851390000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/950","janUrl":"https://www.sofmap.com/product_detail.aspx?sku=12172247"},
  {"id":"bandai002000728","name":"MG 强袭自由高达","brand":"万代","grade":"MG","scale":"1/100","machineCode":"ZGMF-X20A","productNo":"2000728","version":"通常版","englishName":"Strike Freedom Gundam","aliases":"强自 强袭自由 敢达 BANDAI","jan":"4543112480835","releaseDate":"2006-12-23","priceJpy":"5720","sourceUrl":"https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112480835000","manualUrl":"https://manual.bandai-hobby.net/menus/detail/545","janUrl":"https://www.amiami.jp/top/detail/detail?gcode=GDS-5529A-R"},
  { id: "k1", name: "星空侦察机甲 LM-01", brand: "乐模", grade: "MG", scale: "1/100", intro: "平台样板机体" },
  { id: "k2", name: "银河守卫 GX-07", brand: "星野工业", grade: "HG", scale: "1/144" },
  { id: "k3", name: "黎明骑士 DK-11", brand: "曜石模型", grade: "RG", scale: "1/144", intro: "梯度演示：高细节档" },
];

export const mockModParts: ModPart[] = [
  {
    id: "mp1", authorId: "u1", title: "LM-01 改件头雕·刻线重制",
    intro: "替换式头雕，含两种表情与天线刻线加深", license: "online",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: [],
    glbKey: "demo/lm01-head.glb", pieceCount: 12,
    fitText: "星空侦察机甲 LM-01、MG 独角兽",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
  {
    id: "mp2", authorId: "u2", title: "GX-07 肩甲展翼升级件",
    category: "手办/雕像",
    license: "display", kitIds: ["k2", "k3"], effectPhotos: [],
    authorName: "铁甲马师傅", authorHandle: "iron-ma",
  },
  {
    id: "mp3", authorId: "u1", title: "LM-01 背包推进器改件",
    intro: "开源共享件，原始文件可直接下载", license: "original",
    category: "汽车",
    kitIds: ["k1"], effectPhotos: [],
    fitText: "LM-01 全系通用",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
];

export const mockShops: DesignerShop[] = [
  { id: "s1", ownerId: "u1", platform: "xianyu", url: "https://www.goofish.com", label: "朱雀流的闲鱼小店" },
  { id: "s2", ownerId: "u1", platform: "taobao", url: "https://www.taobao.com", label: "朱雀流的淘宝店" },
];
