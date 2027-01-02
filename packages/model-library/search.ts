import type PocketBase from "pocketbase";
import type { Kit, ModelPhoto } from "@lemo/api-client/domain";
import type { Row } from "@lemo/api-client/records";
import type { unpackCatalog, CatalogTitles } from "./kitCatalog";
import type { withKitTitle, KitTitles } from "./kitTitles";
import type { createKitDiscovery, KitHints, MatchKind, Facet } from "./kitDiscovery";
import type { createKitQuery } from "./kitQuery";
import { fields, KIT_PAGE_SIZE, type createKitMatching, type KitQuery } from "./kitMatching";

type SearchTools = Pick<ReturnType<typeof createKitDiscovery>, "kitHints" | "selectKits">
  & Pick<ReturnType<typeof createKitMatching>, "kitSearchText" | "kitMatcher" | "orderKits">
  & Pick<ReturnType<typeof createKitQuery>, "kitGroups"> & {
    client: () => PocketBase;
    publicCatalogClient?: () => PocketBase;
    backend: () => string;
    businessApi: (path: string) => string;
    catalogUrl: string;
    timeoutSignal: (ms: number) => AbortSignal;
    unpackCatalog: typeof unpackCatalog;
    withKitTitle: typeof withKitTitle;
    rankSearchKits: (rows: Kit[], keyword: string) => Kit[];
    lineCounts: (kits: Kit[]) => [string, number][];
    kitLines: (kit: Kit) => string[];
    pbGroups: (groups: string[][], budget: number) => string[][];
    derivePhotoList: (row: Row) => ModelPhoto[];
    derivePhotoUrl: (row: Row, thumb: string) => string;
    isIntentionalMock: () => boolean;
    q: (value: string) => string;
    remoteBoot: () => Promise<boolean>;
    rk: () => string;
    parseKits: (rows: unknown[]) => Kit[];
    localCatalog: (strict?: boolean) => Promise<Kit[]>;
  };

// 公开目录和标题的短缓存属于当前站点实例。每次读库才取客户端，避免固定登录态。
export function createKitSearch({
  client, publicCatalogClient, backend, businessApi, catalogUrl, timeoutSignal, unpackCatalog, withKitTitle,
  kitHints, selectKits, rankSearchKits, kitSearchText, lineCounts, kitLines, pbGroups,
  kitGroups, kitMatcher, orderKits, derivePhotoList, derivePhotoUrl, isIntentionalMock,
  q, remoteBoot, rk, parseKits, localCatalog,
}: SearchTools) {
  let cachedTitles: { until: number; data: Promise<KitTitles> } | undefined;
  function kitTitles(): Promise<KitTitles> {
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

  function kitFilter(query: KitQuery) {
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
  type LibraryPage = { scores?: Record<string,number>; titles?: CatalogTitles; bank?: string; hints?: KitHints; facets: Facet[]; catalogRows?: Kit[]; lines: [string, number][]; kind: MatchKind };

  async function requestIndex(query: KitQuery, page: number, view: "summary" | "library", signal?: AbortSignal, token?: string) {
    // 兼容没有 AbortSignal.any 的 WebView。用户换词和索引超时走不同的回退路径。
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 6000);
    try {
      const url = businessApi("/api/search/kits");
      if (token && url !== "/api/search/kits") throw Error("搜索服务配置异常");
      const response = await fetch(url, {
        method: "POST", redirect: "error", mode: "same-origin", headers: { "Content-Type": "application/json", ...(token ? {Authorization:"Bearer " + token} : {}) },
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
    const key = Object.values(filters).some(Boolean) ? JSON.stringify(filters) : "";
    if (reuse && recentIndex?.key === key && Date.now() < recentIndex.until) return recentIndex.task;

    const task = requestLibrary(filters);
    if (reuse) {
      recentIndex = { key, until: Date.now() + 30_000, task };
      task.catch(() => { if (recentIndex?.task === task) recentIndex = undefined; });
    }
    return task;
  }

  // 跨站只允许固定的匿名目录读取。索引故障、筛选和订阅都在本站匹配，不能回退到跨站条件查询。
  let snapshot: { until: number; data: Promise<Kit[]> } | undefined;
  function publicRows() {
    if (!publicCatalogClient) throw Error("未配置共享目录");
    if (snapshot && snapshot.until > Date.now()) return snapshot.data;
    const data = Promise.all([publicCatalogClient().collection("kits").getFullList({
      fields: ["id","sourceUrl","releaseDate","collectionId","collectionName","photo","photoCredit","photoSourceUrl",...fields].join(","),
      sort: "name,id", requestKey: rk(),
    }), kitTitles()]).then(([rows,titles]) => parseKits(rows.map(row => row.photo
      ? {...row, imageUrl: derivePhotoUrl(row,"640x0")} : row)).map(kit => withKitTitle(kit,titles)));
    if (typeof window !== "undefined") {
      snapshot = {until: Date.now()+30_000, data};
      data.catch(() => { if (snapshot?.data === data) snapshot = undefined; });
    }
    return data;
  }

  // 有授权的请求不进公开目录缓存。旧索引和断网回退只取固定匿名数据，双方在同一候选集匹配。
  async function scopedCandidates(query: KitQuery & {trend:boolean}, site:Kit[], token:string, trends?:string[] | null):Promise<LibraryPage & {partial?:boolean}> {
    if (!query.trend && backend() !== "mock") {
      const page = await requestIndex(query,1,"library",undefined,token).catch(()=>null);
      if (page?.scoped && Array.isArray(page.facets) && Array.isArray(page.lines)) return page;
    }
    const common = await (backend() === "mock" ? localCatalog() : publicRows()).catch(()=>null);
    return {...catalogCandidates([...(common ?? []), ...site],query,trends), partial:!common || undefined};
  }

  // 精确筛选后再排序。显式演示或未配置索引的自建站仍可用文字资料浏览。
  async function libraryCandidates(query: KitQuery & { trend: boolean }, trends?: string[] | null): Promise<LibraryPage> {
    if (backend() !== "mock") {
      if (publicCatalogClient && query.trend) return catalogCandidates(await publicRows(),query,trends);
      try {
        return await libraryIndex(query);
      } catch {
        if (publicCatalogClient) return catalogCandidates(await publicRows(),query,trends);
        if (!(await remoteBoot())) throw Error("资料库暂不可用");
      }
    }
    const local = backend() === "mock";
    const list = local ? (await localCatalog()).filter(kit => query.catalog === false || kit.sourceUrl)
      : parseKits(await client().collection("kits").getFullList({
        fields: ["id","sourceUrl","releaseDate",...fields].join(","), sort:"name,id", requestKey:rk(),
      }));
    return catalogCandidates(list, query, trends);
  }

  function catalogCandidates(list:Kit[], query:KitQuery & {trend:boolean}, trends?:string[] | null) {
    const allowed = query.trend && trends ? new Set(trends) : null;
    if (query.trend && !allowed) throw Error("热门趋势暂不可用");
    const brand = list.filter(kit => (!allowed || allowed.has(kit.id)) && (query.catalog === false || !query.brand || kit.brand === query.brand));
    const pool = filterBrandKits(brand, { ...query, keyword: "", line: query.line ?? "" });
    const result = selectKits(pool.map(kit => ({ kit, text: kitSearchText(kit) })), query.keyword, !query.literal);
    const { rows, kind } = result;
    orderKits(rows, query);
    return { hints: query.keyword && !/^\d{13}$/.test(query.keyword) ? kitHints(result, query.keyword) : undefined, facets: rows, catalogRows: rows, kind, lines: query.brand ? lineCounts(brand) : [] };
  }

  async function searchKits(query: KitQuery, page: number, signal?: AbortSignal): Promise<SearchPage> {
    // 搜索页一次往返返回可展示的公开摘要，跳过健康探针、译名和详情的串行等待。
    const shared = !!publicCatalogClient && backend() !== "mock";
    if (shared && !query.catalog) query = {...query, literal:true};
    if (shared || (query.catalog && query.keyword && backend() !== "mock" && !/^\d{13}$/.test(query.keyword))) {
      try {
        const result = await requestIndex(query, page, "summary", signal);
        if (Array.isArray(result.items) && Number.isSafeInteger(result.total)) return result;
      } catch (error) {
        if (signal?.aborted) throw error;
        // 兼容旧服务和未配置索引的部署。
      }
    }
    if (signal?.aborted) throw new Error("搜索已取消");
    if (shared || (query.catalog && query.keyword && !/^\d{13}$/.test(query.keyword) && backend() === "mock")) {
      const result = shared ? catalogCandidates(await publicRows(), {...query, trend:false})
        : await libraryCandidates({ ...query, trend: false });
      if (signal?.aborted) throw new Error("搜索已取消");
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
    const result = await client().collection("kits").getList(page, KIT_PAGE_SIZE, {
      signal,
      filter: kitFilter(query), sort: query.newest ? "-releaseDate,name,id" : "name,id", requestKey: signal ? null : rk(),
      fields: "id,collectionId,collectionName,name,brand,grade,scale,photo,photoCredit,photoSourceUrl,sourceUrl,productType,machineCode,productNo,releaseDate,version,aliases,englishName,jan,extraBarcodes",
    });
    return { items: parseKits(result.items.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row)).map(kit => withKitTitle(kit, live)), total: result.totalItems };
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
  async function readKitBatch(ids: string[], signal?: AbortSignal) {
    if (!ids.length || ids.length > KIT_PAGE_SIZE) throw Error("模型查询数量超限");
    const filter = ids.map(id => "id=" + q(id)).join(" || ");
    const batch = await client().collection("kits").getList(1, KIT_PAGE_SIZE, {
      filter, skipTotal: true, signal, requestKey: signal ? null : rk(),
    });
    return parseKits(batch.items.map(row => row.photo
      ? { ...row, photos: derivePhotoList(row), imageUrl: derivePhotoUrl(row, "640x0") } : row));
  }

  /** 列表只富化当前页涉及的机体，按调用方顺序返回，最近使用也复用该顺序。 */
  async function kitsByIds(ids: string[], options: { titles?: "none" | "page" } = {}): Promise<Kit[]> {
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
  async function brandCatalog(brand:string) {
    if (publicCatalogClient) return {brand,kits:(await publicRows()).filter(k=>k.brand===brand),local:false};
    const local=!(await remoteBoot());
    if (local && !isIntentionalMock()) throw new Error("机体库暂不可用");
    const kits=local
      ? (await localCatalog()).filter(k=>k.brand===brand && !!k.sourceUrl)
      : parseKits(await client().collection("kits").getFullList({
        filter:"brand="+q(brand),fields:["id","sourceUrl","releaseDate",...fields].join(","),sort:"name,id",requestKey:rk(),
      }));
    const live = await kitTitles();
    return {brand,kits:kits.map(kit => withKitTitle(kit, live)),local};
  }

  function filterBrandKits(kits: Kit[], query: KitQuery & { line: string }) {
    const matches = kitMatcher(query);
    const rows=kits.filter(k=>(!query.line || kitLines(k).includes(query.line)) && matches(k));
    orderKits(rows, query);
    return rows;
  }

  function brandResults(kits: Kit[], query: KitQuery & { line: string }, page: number) {
    const rows = filterBrandKits(kits, query);
    return { items: rows.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE), total: rows.length };
  }

  // 追踪厂商仅拉取索引字段。一次读取多个厂商，不为每款模型请求详情。
  async function watchedKits(brands: string[], ids: string[]): Promise<Kit[]> {
    if (!brands.length && !ids.length) return [];
    if (publicCatalogClient) return (await publicRows()).filter(k => ids.includes(k.id) || brands.includes(k.brand ?? ""));
    if (!(await remoteBoot())) {
      if (!isIntentionalMock()) throw new Error("资料库暂不可用");
      return (await localCatalog(true)).filter(k => ids.includes(k.id) || (k.sourceUrl && brands.includes(k.brand ?? "")));
    }
    const clauses = [...brands.map(b => "brand=" + q(b)), ...ids.map(id => "id=" + q(id))];
    const kits = new Map<string, Kit>();
    for (let i = 0; i < clauses.length; i += KIT_PAGE_SIZE) {
      const rows = await client().collection("kits").getFullList({
        filter: clauses.slice(i, i + KIT_PAGE_SIZE).join(" || "), requestKey: rk(),
        fields: "id,name,brand,productNo,releaseDate,productType,scale,grade,collectionId,collectionName,photo,photoCredit,photoSourceUrl",
        sort: "-created,id",
      });
      for (const k of parseKits(rows.map(row => row.photo ? { ...row, imageUrl: derivePhotoUrl(row,"640x0") } : row))) kits.set(k.id,k);
    }
    return [...kits.values()];
  }

  return {
    kitTitles, kitFilter, libraryCandidates, scopedCandidates, catalogCandidates, searchKits, readKitBatch, kitsByIds, brandCatalog,
    filterBrandKits, brandResults, watchedKits,
  };
}

/** 请求前分组，不允许专属编号进入共享批次。跨来源同号保留两行，失败不跨库补齐。 */
export async function scopedKits(
  ids:string[], isLocal:(id:string)=>boolean,
  shared:(keys:string[])=>Promise<Kit[]>, local?:(keys:string[])=>Promise<Kit[]>,
  onPartial?:() => void,
) {
  const unique = [...new Set(ids.filter(Boolean))];
  const current = unique.filter(isLocal);
  const common = unique.filter(id=>!isLocal(id));
  // 写入校验默认要求每个来源读取成功。仅明确处理部分失败的展示端可以保留另一侧。
  const index = new Map<string,Kit>();
  async function read(keys:string[], load:(ids:string[])=>Promise<Kit[]>, site:boolean) {
    for (const row of await load(keys)) if (isLocal(row.id) === site) index.set(row.id,row);
  }
  const tasks:Promise<void>[] = [];
  if (common.length) tasks.push(read(common,shared,false));
  if (local && current.length) tasks.push(read(current,local,true));
  if (!onPartial || tasks.length < 2) await Promise.all(tasks);
  else {
    const results = await Promise.allSettled(tasks);
    const failure = results.find(item => item.status === "rejected");
    if (failure) {
      if (results.every(item => item.status === "rejected")) throw failure.reason;
      onPartial();
    }
  }
  return unique.flatMap(id=>index.get(id) ?? []);
}
