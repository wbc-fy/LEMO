import { z } from "zod";

export const newsTopics = ["新品", "出货", "展会", "改良"] as const;
export const newsSchema = z.object({
  date: z.iso.date(), topic: z.enum(newsTopics), brand: z.string().min(1).max(32),
  title: z.string().min(4).max(80), summary: z.string().max(140),
  source: z.string().regex(/^\d{16}$/), kitId: z.string().regex(/^[a-z0-9]{15}$/).optional(),
});
export type Brief = z.infer<typeof newsSchema>;

export const collectedSchema = z.object({
  kit: z.object({
    id: z.string().regex(/^auto[a-f0-9]{11}$/),
    name: z.string().min(2).max(60).regex(/^[^<>\r\n]+$/),
    brand: z.enum(["摩动核","和模线","核金重构","酋长大陆"]),
    grade: z.literal("other"), productType: z.enum(["拼装","成品"]),
    productNo: z.string().regex(/^MN[PQ]-XH\d+[A-Z]*$/).optional(),
    scale: z.string().regex(/^1\/[1-9]\d{0,3}$/).optional(),
    sourceUrl: z.string().url(),
  }).strict(),
  image: z.string().optional(),
}).transform(({kit,image}) => {
  // 老快照可能含资料站缩略图。保留型号，读取与下次落盘时一并去掉旧图。
  return kit.brand === "摩动核" ? {kit,image} : {kit};
}).refine(({kit,image}) => kit.brand === "摩动核"
  ? /^https:\/\/www\.mdhtoy\.com\/MN[PQ]\/\d+\.html$/.test(kit.sourceUrl)
    && !!image && /^https:\/\/www\.mdhtoy\.com\/static\/upload\/image\/[\d/]+\.(png|jpe?g|webp)$/i.test(image)
  : /^https:\/\/www\.hpoi\.net\/hobby\/\d+$/.test(kit.sourceUrl));

export const snapshotSchema = z.object({
  updated: z.iso.datetime(), news: z.array(newsSchema), products: z.array(collectedSchema),
});
export type ModelSnapshot = z.infer<typeof snapshotSchema>;
