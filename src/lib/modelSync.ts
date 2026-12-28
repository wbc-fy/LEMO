import { reviewedEditions } from "./reviewedEditions.mjs";
import { domesticBrands, existingBrands, makerPages } from "./modelBrands.mjs";
import { brands, catalogSource } from "./catalogRegistry.mjs";
import { z } from "zod";

export const newsTopics = ["新品", "出货", "展会", "改良"] as const;
export const newsSchema = z.object({
  date: z.iso.date(), topic: z.enum(newsTopics), brand: z.string().min(1).max(32),
  title: z.string().min(4).max(80), summary: z.string().max(140),
  source: z.string().regex(/^\d{16}$/), kitId: z.string().regex(/^[a-z0-9]{15}$/).optional(),
});
export type Brief = z.infer<typeof newsSchema>;

export const catalogBrands = brands.filter(brand => !existingBrands.includes(brand));
export { makerPages, modelBrands } from "./modelBrands.mjs";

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

const productRow = z.object({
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
});

export const collectedSchema = productRow.refine(({kit,image,imagePage}) => {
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
  return false;
});

// 只兼容已经存在的本地快照，保留展柜依赖的型号和 ID。
// 旧链接、缩略图不再返回或写回。新增和导入只允许 collectedSchema。
const legacyProduct = productRow.extend({
  kit: productRow.shape.kit.extend({
    sourceUrl: z.union([z.literal(""), z.string().regex(/^https:\/\/www\.hpoi\.net\/hobby\/\d+$/)]),
  }),
}).refine(({kit}) => domesticBrands.includes(kit.brand) && kit.grade === "other" &&
  !kit.productNo && !Object.hasOwn(reviewedEditions, kit.id))
  .transform(({kit}) => ({kit: {...kit, sourceUrl: ""}, image: undefined, imagePage: undefined}));

export const snapshotSchema = z.object({
  cursors: z.record(z.string(),z.number().int().min(2).max(9999)).optional(),
  updated: z.iso.datetime(), news: z.array(newsSchema), products: z.array(z.union([collectedSchema, legacyProduct])),
});
export type ModelSnapshot = z.infer<typeof snapshotSchema>;

type Issue = {url:string; reason:string; name?:string};
export type SyncReport = {
  updated:string;
  manufacturers:Array<{brand:string; total:number; added:number; missing:{id:string;name:string}[]; review:Issue[]; errors:Issue[]}>;
};
