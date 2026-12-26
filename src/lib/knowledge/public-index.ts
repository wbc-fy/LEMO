import "server-only";
import { checkedJan, sourceHost } from "./kit-specs";
import { localizedName } from "./kit-chinese";
import { brandOrigin, type Origin } from "./origin";
import { createHash } from "node:crypto";

export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const fields =
  "id,updated,name,brand,grade,scale,productType,productNo,priceJpy,machineCode,version,englishName,aliases,jan,janUrl,releaseDate,intro,sourceUrl";
type Row = Record<string, string>;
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
  pictureVectors?: import("./clip").Vector[];
  learnedTerms?: string[];
  views?: { tags: string[]; vector?: import("./clip").Vector }[];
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

export function indexKit(row: Row): Kit {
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
    // 与 kit_tags.pb.js 对齐，换版失效，改价、修文案或重新跑图不影响结论。
    tagEdition: hash(JSON.stringify([row.id,row.name,row.brand,row.productNo||"",row.version||""])),
    identityHash: hash(
      JSON.stringify([row.id, row.name, row.brand, row.productNo ?? ""]),
    ),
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

// 匿名读取与网站一致的公开集合，严禁转发聊天用户的凭证。
export async function pages(
  base: string,
  collection: "kits" | "mod_parts",
  columns: string,
  filter: string,
  signal: AbortSignal,
) {
  const all: Row[] = [];
  let expected = -1;
  for (let page = 1; page <= 100; page++) {
    const params = new URLSearchParams({
      fields: columns,
      filter,
      sort: "id",
      page: String(page),
      perPage: "1000",
    });
    const res = await fetch(
      base + "/api/collections/" + collection + "/records?" + params,
      { cache: "no-store", redirect: "error", signal },
    );
    if (!res.ok) throw Error("公开目录不可用");
    const data = await res.json();
    if (expected < 0) expected = data.totalItems;
    if (
      !Number.isInteger(expected) ||
      data.totalItems !== expected ||
      !Array.isArray(data.items)
    )
      throw Error("分页快照已变化");
    for (const row of data.items) {
      if (
        !/^[a-z0-9]{15}$/.test(row.id) ||
        !row.updated ||
        (all.length && row.id <= all[all.length - 1].id)
      )
        throw Error("目录标识无效");
      all.push(row);
    }
    if (all.length === expected) return all;
    if (!data.items.length) break;
  }
  throw Error("公开目录不完整");
}

export type Snapshot = {
  kits: Map<string, Kit>;
  version: string;
  changed: number;
  removed: number;
};
export class PublicIndex {
  private current?: Snapshot;
  private pending?: Promise<Snapshot>;
  constructor(private base: string) {}
  // 同时到达的请求共享同步。只更新变化行，旧快照永不原地修改，失败不向模型注入陈旧数据。
  refresh() {
    return (this.pending ??= this.sync().finally(() => {
      this.pending = undefined;
    }));
  }
  private async sync(): Promise<Snapshot> {
    const previous = this.current?.kits;
    const signal = AbortSignal.timeout(previous ? 4500 : 10000);
    const rows = await pages(
      this.base,
      "kits",
      previous ? "id,updated" : fields,
      'sourceUrl != ""',
      signal,
    );
    const kits = new Map<string, Kit>();
    const dirty = new Map<string, string>();
    for (const row of rows) {
      const old = previous?.get(row.id);
      if (old && old.updated === row.updated) kits.set(row.id, old);
      else dirty.set(row.id, row.updated);
    }
    const changed = dirty.size;
    const apply = (row: Row) => {
      if (dirty.get(row.id) !== row.updated)
        throw Error("档案在同步过程中变化");
      kits.set(row.id, indexKit(row));
      dirty.delete(row.id);
    };
    if (!previous) rows.forEach(apply);
    else if (changed > 50) {
      const full = await pages(
        this.base,
        "kits",
        fields,
        'sourceUrl != ""',
        signal,
      );
      if (full.length !== rows.length) throw Error("批量更新未完成");
      for (const row of full) {
        if (dirty.has(row.id)) apply(row);
        else if (kits.get(row.id)?.updated !== row.updated)
          throw Error("批量更新未完成");
      }
    } else if (changed) {
      const filter =
        'sourceUrl != "" && (' +
        [...dirty.keys()].map((id) => 'id="' + id + '"').join(" || ") +
        ")";
      (await pages(this.base, "kits", fields, filter, signal)).forEach(apply);
    }
    if (dirty.size || kits.size !== rows.length) throw Error("档案缺失");
    const removed = previous
      ? [...previous.keys()].filter((id) => !kits.has(id)).length
      : 0;
    const version = hash(JSON.stringify(rows.map((r) => [r.id, r.updated])));
    return (this.current = { kits, version, changed, removed });
  }
}

let index: PublicIndex | undefined;
export function publicBase() {
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) throw Error("未配置公开数据服务");
  return base;
}
export const refreshCatalog = () =>
  (index ??= new PublicIndex(publicBase())).refresh();

export async function publishedParts() {
  const rows = await pages(
    publicBase(),
    "mod_parts",
    "id,updated,title,fitText,status",
    'status="published"',
    AbortSignal.timeout(3000),
  );
  return rows
    .filter((r) => r.status === "published")
    .map((r) => ({
      id: r.id,
      updated: r.updated,
      title: clean(r.title),
      fit: clean(r.fitText),
    }));
}
