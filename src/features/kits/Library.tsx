"use client";

import { pocketBuild } from "@/lib/pocketBuild";
import { businessApi } from "@/lib/edition/business";
import type { CatalogTitles } from "@/lib/kitCatalog";
import type { Kit } from "@/lib/types";
import type { KitHints } from "@/lib/kitDiscovery";
import ExploreHeader from "@/components/ui/ExploreHeader";
import { savesSearches, searchGeneration } from "@/lib/searchPrivacy";
import { exposurePenalty, readExposure, startRound, type Exposure } from "@/lib/kitExposure";
import { recommendKits } from "@/lib/kitRecommendations";
import { getFavoritedPostIds } from "@/lib/api/interactions";
import { useKitExposure } from "./useKitExposure";
import { usePriceOrder, useLatestPrices, usePriceWindow } from "./KitPrices";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import ScanCode from "./ScanCode";
import { brandOptions } from "./useBrandOptions";
import { warmKitCovers } from "./KitCovers";
import Link from "next/link";
import { restoreKitPosition, type KitPosition } from "./kitPosition";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { KitSearchTools } from "@/features/search/KitSearchTools";
import SearchSuggest from "@/features/search/SearchSuggest";
import SearchInput from "@/components/ui/SearchInput";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { IconGrid, IconRows } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import { useCabinetKitState } from "@/features/cabinet/useCabinetKits";
import { useKitWatch } from "./useKitWatch";
import { lookBoosts } from "@lemo/model-library/kitLooks";
import { profile, tuning, visitsFor } from "@/lib/discovery";
import { sessionUserId } from "@/lib/pocketbase";
import { orderLibrary, sortOptions, type LibrarySort, type MatchKind } from "@/lib/kitDiscovery";
import { combinedCandidates, libraryCandidates, KIT_PAGE_SIZE } from "@/lib/api/kits/search";
import { submitKitRequest } from "@/lib/api/kits/requests";
import { catalogAccess } from "@/lib/edition/access";
import { defaultBrowse } from "./siteListing";
import { CatalogStatus } from "./SiteKitLinks";
import { useSiteLibrary, readTrends } from "./useSiteLibrary";
import { siteKit } from "@lemo/cabinet/links";
import { filteredPage } from "@/lib/api/kits/budget";
import { Card } from "./KitCard";
import { libraryRows } from "./libraryRows";

const noRows: Kit[] = [];
const blank = { literal: false, trend: false, sort: "" as LibrarySort, line:"", productType: "", keyword: "", grade: "", brand: "", scale: "" };

let lastLibrary: (KitPosition & { order?: string[]; owner: string; seed: number; generation: number; query: typeof blank; page: number; grid: boolean }) | undefined;

function RequestKit({ initial, close }: { initial: string; close: () => void }) {
  const { user, isRemote, ready } = useAuth();
  const [title, setTitle] = useState(initial);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!user || !isRemote || busy) return;
    setBusy(true);
    try {
      await submitKitRequest(user.id, title.trim());
      setStatus("已提交，等待管理员核对");
      setTitle("");
    } catch { setStatus("未提交，请检查是否重复申请或稍后重试"); }
    finally { setBusy(false); }
  }
  return <Sheet open title="申请收录" onClose={close} className="lm-library-request">
    <div className="lm-col lm-col--loose">
      <label className="lm-field">商品名称与版本
        <input className="lm-input" maxLength={80} placeholder="例如 MG 自由高达 Ver.2.0" value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      {ready && !isRemote ? <p className="lm-meta">{pocketBuild ? "随身离线版无法提交收录申请。" : "当前为本地演示，无法提交收录申请。"}</p> :
        !user ? <Link className="lm-btn lm-btn--primary" href="/login?returnTo=/kits">登录后申请</Link> :
          <Button loading={busy} disabled={title.trim().length < 2} onClick={submit}>提交申请</Button>}
      <span role="status">{status}</span>
    </div>
  </Sheet>;
}

export function Library({ request }: { request?: string }) {
  const { watch, key: owner } = useKitWatch();
  const { ids: owned, ready: cabinetReady } = useCabinetKitState();
  const seed = useRef(0);
  const historySnapshot = useRef<Exposure>({ first: [], rounds: [] });
  const order = useRef<string[] | undefined>(undefined);
  const [kind, setKind] = useState<MatchKind>("exact");
  const [grid,setGrid] = useState(true);
  const restore = useRef<KitPosition | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(blank);
  const [partial,setPartial] = useState(false);
  const [hints, setHints] = useState<KitHints>();
  const [typing, setTyping] = useState(false);
  const [composing, setComposing] = useState(false);
  function search(keyword: string, typing = false) {
    setTyping(typing);
    setPage(1);
    setQuery(prev => ({ ...prev, keyword: keyword.slice(0, 160), literal: false }));
  }
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Kit[]>([]);
  const loadPriceOrder = usePriceOrder();
  const [orderedPrices, setOrderedPrices] = useState<Record<string, string>>({});
  const pricing = query.sort === "low" || query.sort === "high";
  const [latestFailed, setLatestFailed] = useState(false);
  const [orderFailed, setOrderFailed] = useState(false);
  const [priceRetry, retryPrices] = useState(0);
  const latest = useLatestPrices(pricing ? noRows : rows, setLatestFailed, priceRetry);
  const prices = pricing ? orderedPrices : latest;
  const [total, setTotal] = useState(0);
  const [state, setState] = useState("loading");
  useKitExposure(list, rows, owner, seed, request === undefined && defaultBrowse(query) && state === "ready");
  // 同一浏览顺序先排全量轻量索引，后续只回读新增页的档案。
  const cache = useRef<{
    source: unknown;
    query: typeof blank;
    trends?: string[] | null;
    retry: number;
    stamp: number;
    task: Promise<{ publicBrands:string[]; orderFailed:boolean; partial?:boolean; titles?: CatalogTitles; hints?: KitHints; ids: string[]; labels?: Record<string,string>; kind: MatchKind; lines: [string, number][] }>;
  } | null>(null);
  useLayoutEffect(() => {
    if (!owner) return;
    seed.current = crypto.getRandomValues(new Uint32Array(1))[0];
    cache.current = null;
    restore.current = null;
    if (request !== undefined) return;
    const trend = new URLSearchParams(location.search).get("trend") === "1";
    // 主动进入只轮换默认推荐。切换频道保留手动筛选，后退保留整份顺序。
    const saved = lastLibrary;
    const returning = saved && saved.seed === history.state?.lemoLibrary;
    historySnapshot.current = readExposure(owner);
    order.current = undefined;
    if (!saved || saved.owner !== owner || !!saved.query.trend !== trend ||
        (!returning && defaultBrowse(saved.query)) ||
        saved.generation !== searchGeneration || (saved.query.keyword && !savesSearches())) {
      if (saved?.owner === owner) setGrid(saved.grid);
      history.replaceState({ ...history.state, lemoLibrary: seed.current }, "");
      setRows([]);
      setPage(1);
      setQuery({...blank,trend});
      return;
    }
    seed.current = saved.seed;
    if (!returning) history.replaceState({ ...history.state, lemoLibrary: seed.current }, "");
    order.current = saved.order;
    restore.current = saved;
    setQuery(saved.query);
    setGrid(saved.grid);
    setPage(saved.page);
  }, [request, owner]);
  // 完整顺序只留在内存中。当前标签页按账号记上次首批及有限的真实曝光。
  useLayoutEffect(() => {
    if (request !== undefined || !owner) return;
    const save = () => {
      if (location.pathname !== "/kits" || restore.current !== null) return;
      lastLibrary = query.keyword && !savesSearches() ? undefined : { owner, order: order.current, seed: seed.current, generation: searchGeneration, query, page, grid, y: window.scrollY };
    };
    save();
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [request, query, page, grid, owner]);
  useLayoutEffect(() => {
    if (state !== "ready" || !restore.current || !list.current) return;
    return restoreKitPosition(list.current, restore.current, () => { restore.current = null; });
  }, [state]);
  function remember(event: React.MouseEvent<HTMLElement>) {
    const link = (event.target as Element).closest<HTMLAnchorElement>("a.lm-library-open");
    if (!(event.target as Element).closest("a[href]")) return;
    const anchor = link ? { href: link.href, top: link.getBoundingClientRect().top } : undefined;
    const current = {owner, order: order.current, seed: seed.current, generation:searchGeneration, query, page, grid, y:window.scrollY, anchor};
    lastLibrary = query.keyword && !savesSearches() ? undefined : current;
  }
  function toggleTrend() {
    const trend = !query.trend;
    const url = new URL(location.href);
    if (trend) url.searchParams.set("trend","1");
    else url.searchParams.delete("trend");
    // 仅分享公开筛选项，不把搜索内容写入网址。
    history.replaceState({lemoLibrary:seed.current}, "", url);
    setPage(1);
    setQuery({...query,trend});
  }
  const [lines,setLines] = useState<[string,number][]>([]);
  const [suggest, setSuggest] = useState(request);
  const [retry, setRetry] = useState(0);
  const stamp = usePriceWindow();
  const [trends,setTrends] = useState<string[] | null>();
  const availableTrends = useRef<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    // 旧 WebView 缺少 AbortSignal.any。走势超时只影响走势筛选，离开页面则忽略结果。
    let active = true;
    availableTrends.current = [];
    const timer = window.setTimeout(() => controller.abort(), 15000);
    readTrends(businessApi("/api/kits/trends"),controller.signal)
      .then(ids => {
        if (active && !controller.signal.aborted) {
          availableTrends.current = ids;
          setTrends(old=>old && old.join()===ids.join() ? old : ids);
        }
      }).catch(() => { if (active) setTrends(null); })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  },[stamp,retry]);
  // 默认索引与用户无关，身份和展柜偏好仅在排序时需要。恢复历史条件时不猜测首屏。
  const firstIndex = useRef<ReturnType<typeof libraryCandidates> | null>(null);
  useEffect(() => {
    if (request !== undefined) return;
    if (restore.current || (lastLibrary && !defaultBrowse(lastLibrary.query)) || new URLSearchParams(location.search).has("trend")) return;
    const task = libraryCandidates(blank);
    firstIndex.current = task;
    void task.catch(() => {
      if (firstIndex.current === task) firstIndex.current = null;
    });
  }, [request]);
  const priceWindow = pricing ? stamp : 0;
  const catalog = useSiteLibrary(catalogAccess.forOwner(owner),priceWindow,retry);
  const source = catalog.value;
  const siteRows = source?.rows ?? noRows;
  const [publicBrands,setPublicBrands] = useState<string[]>([]);
  const brands = brandOptions(publicBrands,siteRows);
  const trendMissing = query.trend && source?.trends === null;
  const incomplete = catalog.loading || catalog.failed || trendMissing || partial;
  const filteredIds = query.trend ? trends : undefined;
  const visibleRows = rows.filter(k => !siteKit(k.id) || siteRows.includes(k));
  useEffect(() => {
    if (composing || !owner || (!query.sort && !query.keyword && !cabinetReady)) return;
    let active = true;
    const restoring = restore.current !== null;
    const previous = cache.current;
    const refresh = !previous || previous.source !== source || previous.query !== query || previous.retry !== retry || previous.stamp !== priceWindow || previous.trends !== filteredIds;
    const replace = refresh || restoring || page === 1;
    setState("loading");
    if (page === 1) setRows([]);
    async function prepare() {
      const generation = searchGeneration;
      const early = firstIndex.current;
      firstIndex.current = null;
      const initial = defaultBrowse(query);
      const pinned = restoring && !query.sort && !query.keyword ? order.current : undefined;
      const [result, sharedPrices] = await Promise.all([
        combinedCandidates(query, siteRows, query.trend ? [...(filteredIds ?? []),...(source?.trends ?? [])] : undefined,
          query.trend && filteredIds === null ? null :
          initial && early ? early : undefined),
        priceWindow ? loadPriceOrder(priceWindow).catch(() => null) : undefined,
      ]);
      // 热门页和恢复浏览也只用当前查询，避免为菜单再拉一次全目录。
      const publicBrands = [...new Set(result.facets.flatMap(row => !siteKit(row.id) && row.brand ? [row.brand] : []))];
      const prices = !priceWindow ? undefined : {
        amounts: {...sharedPrices?.amounts, ...source?.prices?.amounts},
        labels: {...sharedPrices?.labels, ...source?.prices?.labels},
      };
      if (pinned && pinned.length === result.facets.length) {
        const current = new Set(result.facets.map(row => row.id));
        if (pinned.every(id => current.delete(id))) {
          return { publicBrands, orderFailed:sharedPrices === null, partial:result.partial, titles: result.titles, hints: result.hints, labels: prices?.labels, ids: pinned, kind: result.kind, lines: result.lines };
        }
      }
      const saving = generation === searchGeneration && savesSearches();
      const visits = saving ? visitsFor(sessionUserId()) : [];
      const now = Date.now();
      const looks = !query.keyword && !query.sort && !query.trend
        ? lookBoosts(result.facets, visits, result.bank, now) : undefined;
      const taste = { seed: seed.current, watch, owned, looks, interestWeight: tuning().interest };
      // 热门名单晚到时只更新角标和筛选，不阻塞首屏、不重排已看的卡片。
      const facets = initial ? recommendKits(result.facets, {
        ...taste, now, visits, favorites: new Set(saving ? getFavoritedPostIds() : []),
        trends: new Set([...availableTrends.current,...(source?.trends ?? [])]),
        previous: saving ? new Set(historySnapshot.current.first) : undefined,
        exposure: saving ? exposurePenalty(historySnapshot.current) : undefined,
      }) : query.keyword && !query.sort ? result.facets
        : orderLibrary(result.facets, query.sort, { ...taste, interests: profile(visits, now) }, prices?.amounts);
      // 详情浏览会改变兴趣分，返回时保留原顺序，同时剔除下架款、补上新增款。
      let ids = facets.map(item => item.id);
      if (pinned) {
        const available = new Set(ids);
        ids = pinned.filter(id => available.delete(id)).concat([...available]);
      }
      return { publicBrands, orderFailed:sharedPrices === null, partial:result.partial, titles: result.titles, hints: result.hints, labels: prices?.labels, ids, kind: result.kind, lines: result.lines };
    }
    async function load() {
      const generation = searchGeneration;
      if (query.trend && filteredIds === undefined) return;
      if (query.trend && !filteredIds && !source?.trends?.length) throw Error("热门趋势暂不可用");
      if (refresh || !cache.current) cache.current = { source, query, retry, trends: filteredIds, stamp: priceWindow, task: prepare() };
      const prepared = await cache.current.task;
      const { kind, lines, labels, hints, titles, orderFailed } = prepared;
      if (!active) return;
      setPublicBrands(previous => defaultBrowse(query) && !prepared.partial
        ? prepared.publicBrands : [...new Set([...previous, ...prepared.publicBrands])]);
      setLines(lines);
      setOrderFailed(orderFailed);
      const pageIds = prepared.ids.slice((page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE);
      warmKitCovers(pageIds.filter(id => !siteKit(id)));
      const { items, snapshot } = await filteredPage(prepared, page, siteRows,
        keys => libraryRows(keys, owner, generation, titles), replace);
      if (!active) return;
      // 首屏或恢复失败后，后续页必须继续使用降级后的同一份顺序，直到用户重试。
      if (snapshot !== prepared && cache.current) cache.current.task = Promise.resolve(snapshot);
      const { ids } = snapshot;
      setPartial(!!snapshot.partial);
      order.current = !query.sort && !query.keyword ? ids : undefined;
      if (lastLibrary?.seed === seed.current) lastLibrary.order = order.current;
      if (request === undefined && defaultBrowse(query) && replace && !restoring && items.length) {
        startRound(owner, seed.current, items.slice(0, KIT_PAGE_SIZE).map(k => k.id), generation);
      }
      setRows(old => replace ? items : [...old.slice(0, (page - 1) * KIT_PAGE_SIZE), ...items]);
      if (labels) setOrderedPrices(labels);
      setHints(hints);
      setKind(kind);
      setTotal(ids.length);
      setState("ready");
    }
    const timer = setTimeout(() => {
      load().catch(() => { if (active) setState("error"); });
    }, query.keyword && page === 1 ? 65 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [request, query, composing, page, retry, source, siteRows, filteredIds, priceWindow, loadPriceOrder, owner, cabinetReady, watch, owned]);

  function changeBrand(brand:string) {
    if (brand===query.brand) return;
    cache.current=null;
    setLines([]);
    setPage(1);
    setQuery({...blank,trend:query.trend,brand,keyword:query.keyword,scale:query.scale,sort:query.sort});
  }
  const grades=<ChoiceMenu compact label="等级" value={query.grade} active={!!query.grade}
    options={[{value:"",label:"全部等级"},"HG","RG","MG","MGEX","PG",{value:"other",label:"其他"}]}
    onChange={grade => { setPage(1); setQuery({ ...query, grade }); }} />;

  const showGrade = query.brand==="万代" && (!query.line || query.line==="高达");
  return <>
  <ExploreHeader kits searchReady={rows.length > 0} />
  <main className="lm-page lm-library lm-catalog" data-grid={grid} onClickCapture={remember}>
    {(query.keyword || typing) && <div onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          setTyping(false);
        }
      }}>
      <SearchInput placeholder="搜型号、别名、厂商品番或条码" ariaLabel="搜索模型资料" value={query.keyword}
        onSubmit={() => setTyping(false)} onChange={v => search(v, true)} />
      {typing && query.keyword && !composing && state === "ready" && !/^\d{13}$/.test(query.keyword) &&
        <SearchSuggest keyword={query.keyword} items={hints?.filters.map(term => query.keyword + " " + term) ?? []}
          kits={visibleRows} onPick={word => search(word)} />}
    </div>}
    <div className="lm-catalog-actions">
      <ScanCode found={keyword => { cache.current=null; setLines([]); setPage(1); setQuery({ ...blank, trend:query.trend, keyword }); }} />
      <Link className="lm-product-link" href="/kits/new">新品区</Link>
      <Link className="lm-product-link" href="/kits/watch">想买清单</Link>
      <button type="button" className="lm-product-link" onClick={() => setSuggest(query.keyword)}>申请收录</button>
    </div>
    <div className="lm-library-controls">
      <ChoiceMenu compact label="厂商" value={query.brand} active={!!query.brand}
        options={[{value:"",label:"全部厂商"},...brands]}
        onChange={changeBrand} />
      {query.brand ? <ChoiceMenu compact key={query.brand} label="产品线" value={query.line} active={!!query.line}
        options={[{value:"",label:"全部产品线"},...lines.map(([value,count])=>({value,label:value,count}))]}
        onChange={line=>{setPage(1);setQuery({...query,line,grade:"",productType:""});}} /> : grades}
      <ChoiceMenu compact label="比例" value={query.scale} active={!!query.scale}
        options={[{value:"",label:"全部比例"},"1/144","1/100","1/60","1/72","1/48","1/35","1/24","1/12","1/10","1/8","1/7","1/6"]}
        onChange={scale => { setPage(1); setQuery({...query,scale}); }} />
      <ChoiceMenu compact label="排序" value={query.sort} active={!!query.sort}
        options={sortOptions}
        onChange={value => { setPage(1); setQuery({...query,sort:value as LibrarySort}); }} />
    </div>
    <div className="lm-library-tabs">
      {["","拼装","成品"].map(productType =>
        <button key={productType} type="button" className={"lm-chip" + (productType === query.productType ? " lm-chip--active" : "")}
          aria-pressed={productType === query.productType} onClick={() => { setPage(1); setQuery({ ...query, productType }); }}>
          {productType || "全部"}
        </button>)}
      <button type="button" className={"lm-chip" + (query.trend ? " lm-chip--active" : "")}
        aria-pressed={!!query.trend} onClick={toggleTrend}>热门趋势</button>
      {showGrade && grades}
      <span role="status" className="lm-catalog-count">{state==="loading" || catalog.loading ? "查询中…" : incomplete ? "部分资料暂不可用" : total ? "共 "+total+" 款" : ""}</span>
      <button className="lm-icon-btn lm-catalog-toggle" type="button" aria-label={grid?"切换到列表":"切换到图鉴"} onClick={()=>setGrid(!grid)}>
        {grid ? <IconRows size={19}/> : <IconGrid size={19}/>}
      </button>
    </div>
    <CatalogStatus state={catalog} />
    {trendMissing && <p role="status">本站热门趋势暂不可用 <Button variant="soft" onClick={catalog.retry}>重试</Button></p>}
    {!pocketBuild && (pricing ? orderFailed || source?.prices === null : latestFailed) &&
      <p role="alert">部分报价暂不可用 <Button variant="soft" onClick={() => (pricing ? setRetry : retryPrices)(n=>n+1)}>重试</Button></p>}
    {partial && <p role="alert">共享目录暂不可用 <Button variant="soft" onClick={() => setRetry(n=>n+1)}>重试</Button></p>}
    <KitSearchTools library keyword={query.keyword} hints={state === "ready" ? hints : undefined}
      empty={state === "ready" && !incomplete && !total} literal={query.literal} onPick={word => search(word)}
      onLiteral={literal => { setTyping(false); setPage(1); setQuery({ ...query, literal }); }} />
    {state === "ready" && total > 0 && kind !== "exact" && <p className="lm-meta" role="status">
      {kind === "similar" ? "没有完全匹配的模型，以下是相近型号" : "没有相关型号，试试这些模型"}
    </p>}
    {!!priceWindow && <p className="lm-meta">按今日各平台最低参考价排序，暂无报价的型号排在最后</p>}
    {state==="error" && <p role="alert">暂时无法查询</p>}
    {state==="ready" && !incomplete && !total && <p role="status">{query.trend ? "没有符合条件的热门模型，试试取消「热门趋势」筛选" : "没有匹配的商品，试试其他名称或申请收录"}</p>}
    {state === "loading" && !rows.length && <div className="lm-library-grid" aria-hidden>{[1,2,3,4].map(i=><div className="lm-catalog-loading" key={i}/>)}</div>}
    <div ref={list} className="lm-library-grid">{visibleRows.map((k,i) => <Card dateOrder={query.sort==="new" || query.sort==="old"} trend={(siteKit(k.id) ? source?.trends : trends)?.includes(k.id)} quote={prices[k.id]} priority={i < 4} key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    {state === "error" && <Button variant="soft" onClick={() => setRetry(n => n + 1)}>重试</Button>}
    {state === "ready" && total > page * KIT_PAGE_SIZE && <Button block variant="soft" onClick={() => setPage(p => p + 1)}>加载更多</Button>}
    {suggest !== undefined && <RequestKit initial={suggest} close={() => setSuggest(undefined)} />}
  </main>
  </>;
}
