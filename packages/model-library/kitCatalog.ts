import type { Facet } from "./kitDiscovery";
import type { KitTitles } from "./kitTitles";
import type { Kit } from "@lemo/api-client/domain";

export type CatalogTitles = { entries: KitTitles; until: number };
type Row = Facet & { line?: string; machineCode?: string };
const fields = ["id", "brand", "grade", "scale", "productType", "releaseDate", "line", "machineCode", "lookKey"] as const;

// 同列放在一起，压缩重复的厂商、系列等。只带已通过型号核对的译名，不序列化整条资料。
export function packCatalog(facets: Row[], kits: Kit[], bank: string) {
  const columns = Object.fromEntries(fields.map(key => [key, facets.map(row => row[key])]));
  const titles: [number, string, string, string][] = [];
  kits.forEach(({ localizedName, name, brand, sourceUrl }, i) => {
    if (localizedName && brand !== undefined && sourceUrl !== undefined) {
      titles.push([i, name, sourceUrl, localizedName]);
    }
  });
  return { columns, titles, bank };
}

export function unpackCatalog(data: ReturnType<typeof packCatalog>) {
  const { columns, titles, bank } = data;
  const invalid = () => { throw Error("目录格式不兼容"); };
  if (!columns || typeof bank !== "string" || !Array.isArray(titles) ||
      !fields.every(key => Array.isArray(columns[key]) && columns[key].length === columns.id.length &&
        columns[key].every(value => value === null || typeof value === "string"))) return invalid();
  const facets = columns.id.map((id, i): Row => {
    if (!id || typeof id !== "string") return invalid();
    return {
      id, brand: columns.brand[i] ?? undefined, grade: (columns.grade[i] ?? undefined) as Row["grade"],
      scale: columns.scale[i] ?? undefined, productType: columns.productType[i] ?? undefined,
      releaseDate: columns.releaseDate[i] ?? undefined, line: columns.line[i] ?? undefined,
      machineCode: columns.machineCode[i] ?? undefined, lookKey: columns.lookKey[i] ?? undefined,
    };
  });
  const entries: KitTitles = Object.create(null);
  for (const [i, name, sourceUrl, title] of titles) {
    const row = facets[i];
    if (!Number.isInteger(i) || typeof row?.brand !== "string" || typeof name !== "string" ||
        typeof sourceUrl !== "string" || typeof title !== "string") return invalid();
    entries[row.id] = { brand: row.brand, name, sourceUrl, title };
  }
  return { facets, titles: { entries, until: Date.now() + 30_000 }, bank, lines: [], kind: "exact" as const };
}

// 网页与单次问答读取相同目录。不同修订的分页不能拼在一起。
export async function readSitePages<T extends { id:string }>(
  read: (page:number) => Promise<{items:T[];more:boolean;revision?:string;unchanged?:boolean}>,
  cached?: {revision:string;items:T[]},
) {
  const rows = new Map<string,T>();
  let version: string | undefined;
  for (let page=1; ;page++) {
    const {items,more,revision,unchanged} = await read(page);
    if (unchanged && page === 1 && cached && revision === cached.revision) return cached;
    if (unchanged || (page > 1 && version !== revision)) throw Error("目录已变化，请重新加载");
    version = revision;
    for (const row of items) rows.set(row.id,row);
    if (!more) return {revision, items:[...rows.values()]};
    if (!items.length || page >= 10000) throw Error("读取目录失败");
  }
}
