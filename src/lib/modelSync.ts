import { reviewedEditions } from "./reviewedEditions.mjs";
import { releasedBrands } from "./releasedBrands.mjs";
import { brands, catalogSource } from "./catalogRegistry.mjs";
import { z } from "zod";

export const newsTopics = ["新品", "出货", "展会", "改良"] as const;
export const newsSchema = z.object({
  date: z.iso.date(), topic: z.enum(newsTopics), brand: z.string().min(1).max(32),
  title: z.string().min(4).max(80), summary: z.string().max(140),
  source: z.string().regex(/^\d{16}$/), kitId: z.string().regex(/^[a-z0-9]{15}$/).optional(),
});
export type Brief = z.infer<typeof newsSchema>;

// 厂商名称同时供资料库筛选、采集器和后台使用。资料站仅提供事实。
export const companies = {"核金重构":"855","和模线":"930","酋长大陆":"1457","无限维度":"1012","将魂姬":"571","模寿":"694","藏道模型":"835","御模道":"387","橘猫工业":"411","蜗之壳":"544","无限新星":"961"} as const;
export const makerPages = {
  "冰感工作室": /^https:\/\/www\.btctoy\.cn\/brand\/\d+\.html$/,
  "Hot Toys": /^https:\/\/www\.hottoys\.jp\/item\/view\/\d{13}\.php$/,
  threezero: /^https:\/\/toydojo\.com\/products\/[a-z0-9_-]+$/i,
  INART: /^https:\/\/global\.inart\.studio\/products\/[a-z0-9_-]+$/i,
  "Good Smile": /^https:\/\/www\.goodsmileus\.com\/products\/[a-z0-9_-]+$/i,
};
const existingBrands = ["摩动核","万代","寿屋","藏玩阁",...Object.keys(companies),...Object.keys(makerPages)] as const;

export const catalogBrands = brands.filter(brand => !existingBrands.includes(brand));
export const modelBrands = [...existingBrands, ...releasedBrands] as const;

// 有独立采集器的厂商只接受以下补充来源。不能借此导入站外图片。
export function supplementSource(brand:string, url:string) {
  const source=catalogSource(url);
  if (brand==="寿屋") return source==="kot" && /\/\d{12,13}$/.test(url);
  if (brand==="万代") return source==="gs" || source==="g2";
  return source==="gs" && ["酋长大陆","无限维度"].includes(brand);
}

// 部分经销商同时经营多个厂商。补录只认逐款核对的版本，不把整站加入白名单。
type Edition = {
  id:string; brand:string; sourceUrl:string; name:string;
  grade:string; productType:string; scale?:string; productNo?:string;
};
export function reviewedEdition(kit:Edition) {
  const editions: Readonly<Record<string, readonly string[]>> = reviewedEditions;
  if (!Object.hasOwn(editions, kit.id) || kit.productNo || !catalogSource(kit.sourceUrl)) return false;
  const [brand, page, name, type, grade, scale] = editions[kit.id];
  return kit.brand === brand && kit.sourceUrl === page && kit.name === name &&
    kit.productType === type && kit.grade === grade && (kit.scale ?? "") === scale;
}

export const collectedSchema = z.object({
  kit: z.object({
    id: z.string().regex(/^auto[a-f0-9]{11}$/),
    name: z.string().min(1).max(60).regex(/^[^<>\r\n]+$/),
    brand: z.enum([...existingBrands, ...catalogBrands]),
    grade: z.enum(["HG","MG","MGEX","PG","RG","other"]), productType: z.enum(["拼装","成品"]),
    productNo: z.string().regex(/^(?:[MT]M#\d+[a-zA-Z0-9-]*|MN[PQ]-XH\d+[A-Z]*|\d{7})$/).optional(),
    aliases: z.string().max(160).optional(),
    englishName: z.string().max(160).optional(),
    scale: z.string().regex(/^1\/[1-9]\d{0,3}$/).optional(),
    sourceUrl: z.string().url(),
  }).strict(),
  image: z.string().optional(),
  imagePage: z.string().optional(),
}).transform(({kit,image,imagePage}): {kit:typeof kit; image?:string; imagePage?:string} => {
  // 已核验版本保留原始输入供下方校验，避免兼容逻辑提前吞掉外链。
  if (Object.hasOwn(reviewedEditions, kit.id)) return {kit, image, imagePage};
  // 老快照可能含资料站缩略图。保留型号，读取与下次落盘时一并去掉旧图。
  return Object.hasOwn(companies,kit.brand) && !supplementSource(kit.brand,kit.sourceUrl) ? {kit} : {kit,image,...(imagePage ? {imagePage} : {})};
}).refine(({kit,image,imagePage}) => {
  const {brand,sourceUrl,productNo,grade} = kit;
  if (Object.hasOwn(reviewedEditions, kit.id)) return !image && !imagePage && reviewedEdition(kit);
  if (!image && supplementSource(brand,sourceUrl)) {
    if (imagePage || productNo) return false;
    if (brand==="万代") return kit.productType==="拼装" && !!kit.scale && kit.name.includes(kit.scale) && grade!=="other"
      && new RegExp("\\b"+grade+"\\b","i").test(kit.name);
    return grade==="other";
  }
  if (brand==="Good Smile" && kit.productType==="拼装")
    return !image && !imagePage && !productNo && grade==="other" && /\bMODEROID\b/i.test(kit.name)
      && /^https:\/\/www\.goodsmileus\.com\/products\/moderoid-[a-z0-9_-]+$/i.test(sourceUrl);
  if (catalogBrands.includes(brand)) return !image && !imagePage && grade==="other" && !productNo && !!catalogSource(sourceUrl);
  if (Object.hasOwn(makerPages,brand)) return !image && !imagePage && grade==="other" && kit.productType==="成品"
    && makerPages[brand as keyof typeof makerPages].test(sourceUrl)
    && (brand==="Hot Toys" ? /^[MT]M#\d+[a-zA-Z0-9-]*$/.test(productNo ?? "") : !productNo);
  if (brand === "万代" && kit.productType === "成品") return grade==="other" && !imagePage && !productNo
    && kit.name.startsWith("FW GUNDAM CONVERGE CORE ")
    && /^https:\/\/www\.bandai\.co\.jp\/candy\/products\/\d{4}\/\d+\.html$/.test(sourceUrl)
    && /^https:\/\/www\.bandai\.co\.jp\/candy\/published\/bnc_files\/product\/\w+\/\w+-product-main\.jpg$/.test(image ?? "");
  if (brand === "万代") return kit.productType === "拼装" && /^\d{7}$/.test(productNo ?? "")
    && /^https:\/\/manual\.bandai-hobby\.net\/menus\/detail\/\d+$/.test(sourceUrl)
    && (imagePage
      ? /^https:\/\/www\.bandaispirits\.co\.jp\/products\/search\/detail\.php\?prd_id=\d+&grp_id=5325$/.test(imagePage)
        && /^https:\/\/bandai-a\.akamaihd\.net\/bc\/img\/model\/b\/\d+_1\.jpg$/.test(image ?? "")
      : /^https:\/\/bandai-hobby\.net\/images\/\d{1,7}(?:_\w+)?\.jpe?g$/i.test(image ?? ""));
  if (imagePage) return false;
  if (grade !== "other") return false;
  if (brand === "摩动核") return /^MN[PQ]-XH\d+[A-Z]*$/.test(productNo ?? "")
    && /^https:\/\/www\.mdhtoy\.com\/MN[PQ]\/\d+\.html$/.test(sourceUrl)
    && /^https:\/\/www\.mdhtoy\.com\/static\/upload\/image\/[\d/]+\.(png|jpe?g|webp)$/i.test(image ?? "");
  if (productNo) return false;
  if (brand === "寿屋") return /^https:\/\/kotobukiya-us\.com\/products\/\d+$/.test(sourceUrl)
    && /^https:\/\/kotobukiya-us\.com\/cdn\/shop\/files\/[\w.%+-]+\.(?:png|jpe?g|webp)\?v=\d+&width=\d+$/i.test(image ?? "");
  if (brand === "藏玩阁") return /^https:\/\/www\.cangtoys\.com\/products\/\w+\.html$/.test(sourceUrl)
    && /^https:\/\/www\.cangtoys\.com\/resource\/images\/\w+\.(?:jpg|png)$/i.test(image ?? "");
  return Object.hasOwn(companies,brand) && /^https:\/\/www\.hpoi\.net\/hobby\/\d+$/.test(sourceUrl);
});

export const snapshotSchema = z.object({
  cursors: z.record(z.string(),z.number().int().min(2).max(9999)).optional(),
  updated: z.iso.datetime(), news: z.array(newsSchema), products: z.array(collectedSchema),
});
export type ModelSnapshot = z.infer<typeof snapshotSchema>;

type Issue = {url:string; reason:string; name?:string};
export type SyncReport = {
  updated:string;
  manufacturers:Array<{brand:string; total:number; added:number; missing:{id:string;name:string}[]; review:Issue[]; errors:Issue[]}>;
};
