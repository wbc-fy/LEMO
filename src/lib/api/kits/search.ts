import { businessApi } from "@/lib/edition/business";
import { catalogUrl, unpackCatalog, type CatalogTitles } from "../../kitCatalog";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { withKitTitle, type KitTitles } from "../../kitTitles";
import { apiConfig } from "../../config";
import { kitHints, selectKits, type KitHints, type MatchKind, type Facet } from "../../kitDiscovery";
import { rankSearchKits } from "../../searchRank";
import { kitSearchText } from "../../kitMatching";
import { lineCounts, kitLines } from "../../kitLines";
import { pbGroups } from "../../searchTerms";
import { fields, kitGroups, kitMatcher, KIT_PAGE_SIZE, orderKits, type KitQuery } from "../../kitMatching";
export { KIT_PAGE_SIZE, kitTerms, matchesKit, type KitQuery } from "../../kitMatching";
import { derivePhotoList, derivePhotoUrl, isIntentionalMock, q, remoteBoot, rk } from "../core";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { pb, toolPb } from "../../pocketbase";
import { kitSchema, parseRows } from "../../schemas";
import { localCatalog } from "./localCatalog";
import type { Kit } from "../../types";

let cachedTitles: { until: number; data: Promise<KitTitles> } | undefined;
export function kitTitles(): Promise<KitTitles> {
  if (typeof window === "undefined") return Promise.resolve({});
  if (!cachedTitles || Date.now() >= cachedTitles.until) {
    const data = fetch(businessApi("/api/kit-titles"), { signal: timeoutSignal(2500) })
      .then(async response => response.ok ? await response.json() ?? {} : {})
      .catch(() => ({}));
    cachedTitles = { until: Date.now() + 60_000, data };
  }
  return cachedTitles.data;
}

// PB 的 ~ 遇到 % 时不再自动包裹通配符，用户输入一律按字面量搜索。
function contains(value: string) {
  return q("%" + value.replace(/[\\%_]/g, "\\$&") + "%");
}

export function kitFilter(query: KitQuery) {
  const groups = kitGroups(query.keyword);
  const clauses = pbGroups(groups, 24 - 2 * groups.length).map(group => {
    const [term] = group;
    if (/^\d{13}$/.test(term)) return "(jan=" + q(term) + " || extraBarcodes~" + contains(term) + ")";
    const hits = fields.map(field => field + "~" + contains(term));
    for (const alias of group.filter(word => word !== term)) {
      for (const field of ["name", "intro", "aliases", "englishName"]) hits.push(field + "~" + contains(alias));
    }
    return "(" + hits.join(" || ") + ")";
  });
  if (query.productType) clauses.push("productType=" + q(query.productType));
  if (query.machineCode) clauses.push("machineCode=" + q(query.machineCode));
  if (query.brand.trim()) clauses.push("brand~" + contains(query.brand.trim()));
  if (query.grade) clauses.push("grade=" + q(query.grade));
  if (query.scale.trim()) clauses.push("scale=" + q(query.scale.trim()));
  return clauses.join(" && ");
}

type SearchPage = { hints?: KitHints; items: Kit[]; total: number; kind?: MatchKind };
// 直读目录时已解析出完整的搜索字段，调试页可复用它们，避免每次输入都重拉全库。
type LibraryPage = { titles?: CatalogTitles; bank?: string; hints?: KitHints; facets: Facet[]; catalogRows?: Kit[]; lines: [string, number][]; kind: MatchKind };

async function requestIndex(query: KitQuery, page: number, view: "summary" | "library", signal?: AbortSignal) {
  // 兼容没有 AbortSignal.any 的 WebView。用户换词和索引超时走不同的回退路径。
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 6000);
  try {
    const response = await fetch(businessApi("/api/search/kits"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...query, page, view }), signal: controller.signal,
    });
    if (!response.ok) throw Error("模型索引不可用");
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

async function requestLibrary(filters: KitQuery & { trend: boolean }): Promise<LibraryPage> {
  // 和 HTML、探索切换按钮发出的预加载保持相同 URL、凭据模式及请求头。
  let signal: AbortSignal | undefined;
  if (typeof window !== "undefined" && !Object.values(filters).some(Boolean)) {
    signal = timeoutSignal(6000);
    const response = await fetch(catalogUrl, { signal });
    if (response.ok) {
      try {
        return unpackCatalog(await response.json());
      } catch (error) {
        if (signal.aborted) throw error;
      }
    } else if (response.status !== 404 && response.status !== 405) {
      throw Error("模型索引不可用");
    }
  }
  // 仅旧服务不支持 GET 或格式不兼容时回退 POST，两次请求共用原有超时。
  const data = await requestIndex(filters, 1, "library", signal);
  if (!Array.isArray(data.facets) || !Array.isArray(data.lines)) throw Error("索引版本不兼容");
  return data;
}

// 只在浏览器短暂保留最近一份公开目录。排序和偏好在本机应用，搜索和走势始终重新查询。
let recentIndex: { key: string; until: number; task: Promise<LibraryPage> } | undefined;

function libraryIndex({ sort, ...filters }: KitQuery & { trend: boolean; sort?: string }) {
  const reuse = typeof window !== "undefined" && !filters.keyword && !filters.trend;
  const key = JSON.stringify(filters);
  if (reuse && recentIndex?.key === key && Date.now() < recentIndex.until) return recentIndex.task;

  const task = requestLibrary(filters);
  if (reuse) {
    recentIndex = { key, until: Date.now() + 30_000, task };
    task.catch(() => { if (recentIndex?.task === task) recentIndex = undefined; });
  }
  return task;
}

// 精确筛选后再排序。显式演示或未配置索引的自建站仍可用文字资料浏览。
export async function libraryCandidates(query: KitQuery & { trend: boolean }, trends?: string[] | null): Promise<LibraryPage> {
  if (apiConfig.backend !== "mock") {
    try {
      return await libraryIndex(query);
    } catch {
      if (!(await remoteBoot())) throw Error("资料库暂不可用");
    }
  }
  const local = apiConfig.backend === "mock";
  const list = local ? (await localCatalog()).filter(kit => kit.sourceUrl)
    : parseRows(kitSchema, await (sharedAccount ? toolPb() : pb()).collection("kits").getFullList({
      fields: ["id","sourceUrl","releaseDate",...fields].join(","), sort:"name,id", requestKey:rk(),
    }));
  const allowed = query.trend && trends ? new Set(trends) : null;
  if (query.trend && !allowed) throw Error("热门趋势暂不可用");
  const brand = list.filter(kit => (!allowed || allowed.has(kit.id)) && (!query.brand || kit.brand === query.brand));
  const pool = filterBrandKits(brand, { ...query, keyword: "", line: query.line ?? "" });
  const result = selectKits(pool.map(kit => ({ kit, text: kitSearchText(kit) })), query.keyword, !query.literal);
  const { rows, kind } = result;
  return { hints: query.keyword ? kitHints(result, query.keyword) : undefined, facets: rows, catalogRows: rows, kind, lines: query.brand ? lineCounts(brand) : [] };
}

export async function searchKits(query: KitQuery, page: number, signal?: AbortSignal): Promise<SearchPage> {
  // 搜索页一次往返返回可展示的公开摘要，跳过健康探针、译名和详情的串行等待。
  if (query.catalog && query.keyword && apiConfig.backend !== "mock" && !/^\d{13}$/.test(query.keyword)) {
    try {
      const result = await requestIndex(query, page, "summary", signal);
      if (Array.isArray(result.items) && Number.isSafeInteger(result.total)) return result;
    } catch (error) {
      if (signal?.aborted) throw error;
      // 兼容旧服务和未配置索引的部署，沿用 PB 文字检索。
    }
  }
  if (signal?.aborted) throw new Error("搜索已取消");
  if (query.catalog && query.keyword && !/^\d{13}$/.test(query.keyword) && apiConfig.backend === "mock") {
    const result = await libraryCandidates({ ...query, trend: false });
    return { items: (result.catalogRows ?? []).slice((page-1)*KIT_PAGE_SIZE, page*KIT_PAGE_SIZE),
      kind: result.kind, hints: result.hints, total: result.facets.length };
  }
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("机体库暂不可用");
    // 纯演示机体仍供改件关系选择，不混进商品资料库。
    const matches = kitMatcher(query);
    const live = query.catalog ? await kitTitles() : {};
    const rows = (await localCatalog()).map(kit => withKitTitle(kit, live)).filter(kit => (!query.catalog || !!kit.sourceUrl) && matches(kit));
    if (query.keyword && !query.newest) return { items: rankSearchKits(rows, query.keyword).slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
    orderKits(rows, query);
    return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
  }
  const live = query.catalog ? await kitTitles() : {};
  if (signal?.aborted) throw new Error("搜索已取消");
  const result = await (sharedAccount ? toolPb() : pb()).collection("kits").getList(page, KIT_PAGE_SIZE, {
    signal,
    filter: kitFilter(query), sort: query.newest ? "-releaseDate,name,id" : "name,id", requestKey: signal ? null : rk(),
    fields: "id,collectionId,collectionName,name,brand,grade,scale,photo,photoCredit,photoSourceUrl,sourceUrl,productType,machineCode,productNo,releaseDate,version,aliases,englishName,jan,extraBarcodes",
  });
  return { items: parseRows(kitSchema, result.items.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row)).map(kit => withKitTitle(kit, live)), total: result.totalItems };
}

// 每页译名与档案同时获取。旧服务即使忽略 ids，仍只按型号身份核对。
async function pageTitles(ids: string[]): Promise<KitTitles> {
  if (typeof window === "undefined") return {};
  try {
    const response = await fetch(businessApi("/api/kit-titles?ids=" + encodeURIComponent(ids.join(","))), { signal: timeoutSignal(2500) });
    return response.ok ? await response.json() ?? {} : {};
  } catch { return {}; }
}

// 公开页面在服务端直接读一批匿名记录，不经过登录、迁移或额外的健康探测。
// 指定外部信号时禁用 SDK 的自动取消，否则 SDK 会用自己的信号覆盖请求期限。
export async function readKitBatch(ids: string[], signal?: AbortSignal) {
  if (!ids.length || ids.length > KIT_PAGE_SIZE) throw Error("模型查询数量超限");
  const filter = ids.map(id => "id=" + q(id)).join(" || ");
  const batch = await (sharedAccount ? toolPb() : pb()).collection("kits").getList(1, KIT_PAGE_SIZE, {
    filter, skipTotal: true, signal, requestKey: signal ? null : rk(),
  });
  return parseRows(kitSchema, batch.items.map(row => row.photo
    ? { ...row, photos: derivePhotoList(row), imageUrl: derivePhotoUrl(row, "640x0") } : row));
}

/** 列表只富化当前页涉及的机体，按调用方顺序返回，最近使用也复用该顺序。 */
export async function kitsByIds(ids: string[], options: { titles?: "none" | "page" } = {}): Promise<Kit[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const rows: Kit[] = [];
  const titles: KitTitles = {};
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("机体库暂不可用");
    rows.push(...await localCatalog());
    if (options.titles === "page") Object.assign(titles, await kitTitles());
  } else {
    async function loadBatch(i: number) {
      const page = unique.slice(i, i + KIT_PAGE_SIZE);
      const [batch, live] = await Promise.all([
        readKitBatch(page),
        options.titles === "page" ? pageTitles(page) : undefined,
      ]);
      if (live) Object.assign(titles, live);
      rows.push(...batch);
    }
    // 从详情返回时可能要恢复多页。每轮最多三页，最终按 unique 的顺序组装。
    for (let start = 0; start < unique.length; start += 3 * KIT_PAGE_SIZE) {
      const tasks = [];
      for (let i = start; i < Math.min(start + 3 * KIT_PAGE_SIZE, unique.length); i += KIT_PAGE_SIZE) {
        tasks.push(loadBatch(i));
      }
      await Promise.all(tasks);
    }
  }
  const live = options.titles || !rows.some(row => row.sourceUrl) ? titles : await kitTitles();
  const index = new Map(rows.map(row => [row.id, withKitTitle(row, live)]));
  return unique.flatMap(id => index.get(id) ?? []);
}

// 选厂后只取该厂商的检索字段。先按全量索引分类，再为当前页加载图片及详情。
export async function brandCatalog(brand:string) {
  const local=!(await remoteBoot());
  if (local && !isIntentionalMock()) throw new Error("机体库暂不可用");
  const kits=local
    ? (await localCatalog()).filter(k=>k.brand===brand && !!k.sourceUrl)
    : parseRows(kitSchema,await (sharedAccount ? toolPb() : pb()).collection("kits").getFullList({
      filter:"brand="+q(brand),fields:["id","sourceUrl","releaseDate",...fields].join(","),sort:"name,id",requestKey:rk(),
    }));
  const live = await kitTitles();
  return {brand,kits:kits.map(kit => withKitTitle(kit, live)),local};
}

export function filterBrandKits(kits: Kit[], query: KitQuery & { line: string }) {
  const matches = kitMatcher(query);
  const rows=kits.filter(k=>(!query.line || kitLines(k).includes(query.line)) && matches(k));
  orderKits(rows, query);
  return rows;
}

export function brandResults(kits: Kit[], query: KitQuery & { line: string }, page: number) {
  const rows = filterBrandKits(kits, query);
  return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
}

// 追踪厂商仅拉取索引字段。一次读取多个厂商，不为每款模型请求详情。
export async function watchedKits(brands: string[], ids: string[]): Promise<Kit[]> {
  if (!brands.length && !ids.length) return [];
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("资料库暂不可用");
    return (await localCatalog(true)).filter(k => ids.includes(k.id) || (k.sourceUrl && brands.includes(k.brand ?? "")));
  }
  const clauses = [...brands.map(b => "brand=" + q(b)), ...ids.map(id => "id=" + q(id))];
  const kits = new Map<string, Kit>();
  for (let i = 0; i < clauses.length; i += KIT_PAGE_SIZE) {
    const rows = await (sharedAccount ? toolPb() : pb()).collection("kits").getFullList({
      filter: clauses.slice(i, i + KIT_PAGE_SIZE).join(" || "), requestKey: rk(),
      fields: "id,name,brand,productNo,releaseDate,productType,scale,grade,collectionId,collectionName,photo,photoCredit,photoSourceUrl",
      sort: "-created,id",
    });
    for (const k of parseRows(kitSchema, rows.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row))) kits.set(k.id,k);
  }
  return [...kits.values()];
}
