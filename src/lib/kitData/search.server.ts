import "server-only";
import { checkedJan, sourceHost } from "../knowledge/kit-specs";
import { localizedName } from "../knowledge/kit-chinese";
import { brandOrigin, type Origin } from "../knowledge/origin";
import { editionKeys, hash, type MasterRow } from "./master.server";

// 仅供检索与引用的派生文档。厂商原始行不写入译名、推断或审核结果。
export type Kit = {
  identityHash?: string;
  tagEdition?: string;
  machineCode?: string;
  version?: string;
  englishName?: string;
  zh?: string;
  visual?: string;
  pageNote?: string;
  flashChecked?: number;
  paletteCount?: number;
  palette?: string;
  pictureVectors?: import("../knowledge/clip").Vector[];
  learnedTerms?: string[];
  views?: { tags: string[]; vector?: import("../knowledge/clip").Vector }[];
  playerTerms?: string[];
  feedback?: string;
  specs?: string;
  size?: string;
  jan?: string;
  detailKey?: string;
  pendingVerification?: boolean;
  verificationIssue?: string;
  /** 品牌产地；未登记品牌为 undefined，不参与国内/海外过滤 */
  origin?: Origin;
  id: string;
  updated: string;
  name: string;
  brand: string;
  grade: string;
  scale: string;
  productType: string;
  productNo: string;
  priceJpy: number | null;
  sourceUrl: string;
  text: string;
  search: string;
};
export const cleanKitField = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/[\x00-\x1f<>［］\[\]]/g, " ")
        .trim()
        .slice(0, 120)
    : "";
const clean = cleanKitField;
export const compact = (v: string) =>
  v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·\-_/]/g, "");

export function indexKit(row: MasterRow): Kit {
  const [name, brand, grade, scale] = [
    row.name,
    row.brand,
    row.grade,
    row.scale,
  ].map(clean);
  if (!name || !brand) throw Error("模型档案不完整");
  const zh = localizedName(name);
  const barcode = checkedJan(row.jan, row.janUrl);
  const host = sourceHost(row.sourceUrl);
  const text = [
    brand,
    name,
    grade === "other" ? "" : grade,
    scale,
    clean(row.productType),
    clean(row.version),
    clean(row.productNo) && "品番 " + clean(row.productNo),
    clean(row.machineCode),
    barcode,
    clean(row.releaseDate),
    clean(row.intro),
    zh && "中文检索别名 " + zh,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    id: row.id,
    detailKey:
      brand === "寿屋"
        ? hash(
            JSON.stringify([
              row.id,
              row.name,
              row.brand,
              row.productNo || "",
              row.sourceUrl,
              row.updated,
            ]),
          )
        : undefined,
    ...editionKeys(row),
    updated: row.updated,
    name,
    jan: barcode ? row.jan : undefined,
    zh: zh || undefined,
    brand,
    origin: brandOrigin(brand),
    grade,
    scale,
    productType: clean(row.productType),
    productNo: clean(row.productNo),
    machineCode: clean(row.machineCode),
    version: clean(row.version),
    englishName: clean(row.englishName),
    priceJpy: /^[1-9][0-9]{0,6}$/.test(row.priceJpy)
      ? Number(row.priceJpy)
      : null,
    sourceUrl: String(row.sourceUrl ?? ""),
    text: host ? text + " · 档案来源 " + host : text,
    search: compact(
      [text, clean(row.englishName), clean(String(row.aliases || ""))].join(
        " ",
      ),
    ),
  };
}
