"use client";

import { kitLine } from "@/features/mascot/collectionLines";
import ExploreHeader from "@/components/ui/ExploreHeader";
import { savesSearches, searchGeneration } from "@/lib/searchPrivacy";
import { exposurePenalty, readExposure, startRound, type Exposure } from "@/lib/kitExposure";
import { recommendKits } from "@/lib/kitRecommendations";
import { getFavoritedPostIds } from "@/lib/api/interactions";
import { useKitExposure } from "./useKitExposure";
import QuoteReview from "./QuoteReview";
import KitPrices, { usePriceOrder, useLatestPrices, usePriceWindow } from "./KitPrices";
import TopBar from "@/components/ui/TopBar";
import ProductGallery from "./ProductGallery";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import ScanCode from "./ScanCode";
import { kitLines } from "@/lib/kitLines";
import { modelBrands } from "@/lib/modelSync";
import { listCover } from "@/lib/listCover";
import { useKitCover, warmKitCovers } from "./KitCovers";
import { kitArtSource } from "@/lib/kitArt";
import { releaseLabel, today } from "@/lib/kitWatch";
import { purchase } from "@/lib/kitProduct";
import { copyText } from "@/lib/utils";
import Link from "next/link";
import { restoreKitPosition, type KitPosition } from "./kitPosition";
import { watchNearCover } from "./watchNearCover";
import { memo, useLayoutEffect, useEffect, useRef, useState } from "react";
import { KitSearchTools } from "@/features/search/KitSearchTools";
import SearchSuggest from "@/features/search/SearchSuggest";
import type { KitHints } from "@/lib/kitDiscovery";
import SearchInput from "@/components/ui/SearchInput";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { IconGrid, IconRows, IconSearch, IconChevronRight, IconPlus } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import { useCabinetKits, useCabinetKitState } from "@/features/modparts/KitMarket";
import { kitReference, type CatalogNote } from "@/lib/kitReferences";
import { displayKitTitle, kitIntroduction } from "@/lib/kitText";
import { useKitWatch } from "./useKitWatch";
import { lookBoosts } from "@/lib/kitLooks";
import { SimilarKits, useSimilarKits } from "./SimilarKits";
import { useVisit } from "@/features/feed/useVisit";
import { kitFeatures, profile, tuning, visitsFor } from "@/lib/discovery";
import { sessionUserId } from "@/lib/pocketbase";
import { orderLibrary, sortOptions, type LibrarySort, type MatchKind } from "@/lib/kitDiscovery";
import { kitTitles, libraryCandidates, kitsByIds, searchKits, KIT_PAGE_SIZE } from "@/lib/api/modparts/kitSearch";
import { WishButton } from "./WatchActions";
import ThreadSection from "@/features/feed/ThreadSection";
import KitCommunity from "./KitCommunity";
import { pb } from "@/lib/pocketbase";
import type { Kit } from "@/lib/types";

const noRows: Kit[] = [];
const blank = { literal: false, trend: false, sort: "" as LibrarySort, line:"", productType: "", keyword: "", grade: "", brand: "", scale: "" };

function defaultBrowse(q: typeof blank) {
  return !q.trend && !q.keyword && !q.brand && !q.grade && !q.line && !q.scale && !q.productType && !q.sort;
}

let lastLibrary: (KitPosition & { order?: string[]; owner: string; seed: number; generation: number; query: typeof blank; page: number; grid: boolean }) | undefined;

export const Card = memo(function Card({ kit, owned, quote, trend, dateOrder, priority = false, showRelease = true }: { dateOrder?: boolean; trend?: boolean; quote?: string; priority?: boolean; showRelease?: boolean; kit: Kit; owned: boolean }) {
  const [broken, setBroken] = useState<string>();
  const preview = useKitCover(kit);
  const original = kit.imageUrl || preview?.image;
  const thumb = preview && original ? listCover(original) : original;
  const direct = preview?.thumbnail;
  const image = broken === original || broken === thumb ? original : direct && direct !== broken ? direct : thumb;
  const art = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = art.current;
    if (!node || !image || priority || near) return;
    return watchNearCover(node, () => setNear(true));
  }, [image, priority, near]);
  const source = kitArtSource(kit);
  const release = showRelease && kit.releaseDate ? releaseLabel(kit.releaseDate, today()) : "";
  return <article className="lm-library-card">
    <Link prefetch={false} className="lm-library-open" href={"/kits/" + encodeURIComponent(kit.id)}>
      {image && image !== broken ? <span ref={art} className="lm-library-art">
        {(priority || near) && <img src={image} alt={displayKitTitle(kit)} decoding="async" fetchPriority={priority ? "high" : "auto"}
          width={112} height={112} onError={() => setBroken(image)} />}
      </span> : <span className="lm-library-art lm-library-placeholder"><strong>{kit.brand}</strong>{kit.productNo || kit.scale || kit.productType}</span>}
      <span className="lm-library-copy">
        <strong>{displayKitTitle(kit)}</strong>
        <span>{[kit.brand,kit.productType,kit.grade !== "other" && kit.grade,kit.scale].filter(Boolean).join(" · ")}</span>
        {(kit.machineCode || kit.productNo && !kit.name.includes(kit.productNo)) && <small>{kit.machineCode || kit.productNo}</small>}
        {trend && <em className="lm-trend-tag"><svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path d="M1 11 6 5 10 8 15 2" stroke="currentColor" fill="none" strokeWidth="2" />
        </svg>热门趋势</em>}
        {quote && <b>{quote}</b>}
        {dateOrder ? <span>{kit.releaseDate ? "发售 · " + kit.releaseDate : "发售日期待定"}</span> : release && <small>{release}</small>}
        {!kit.imageUrl && preview ? <small>图源 · {preview.site}</small> :
          source && <small>{kit.imageUrl ? "图片署名" : "图源"} · {source.credit}</small>}
        {owned && <em>已入柜</em>}
      </span>
      <IconChevronRight size={16} />
    </Link>
  </article>;
});

function RequestKit({ initial, close }: { initial: string; close: () => void }) {
  const { user, isRemote, ready } = useAuth();
  const [title, setTitle] = useState(initial);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!user || !isRemote || busy) return;
    setBusy(true);
    try {
      await pb().collection("kit_requests").create({ ownerId: user.id, title: title.trim(), status: "pending" });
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
      {ready && !isRemote ? <p className="lm-meta">当前为本地演示，无法提交收录申请。</p> :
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
  const latest = useLatestPrices(pricing ? noRows : rows);
  const prices = pricing ? orderedPrices : latest;
  const [total, setTotal] = useState(0);
  const [state, setState] = useState("loading");
  useKitExposure(list, rows, owner, seed, request === undefined && defaultBrowse(query) && state === "ready");
  // 同一浏览顺序先排全量轻量索引，后续只回读新增页的档案。
  const cache = useRef<{
    query: typeof blank;
    trends?: string[] | null;
    retry: number;
    stamp: number;
    task: Promise<{ hints?: KitHints; ids: string[]; labels?: Record<string,string>; kind: MatchKind; lines: [string, number][] }>;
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
    fetch("/api/kits/trends", { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw Error();
        const ids: string[] = await res.json();
        if (!Array.isArray(ids) || !ids.every(id=>typeof id==="string" && /^[a-z0-9]{15}$/.test(id))) throw Error();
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
    void kitTitles();
    if (restore.current || (lastLibrary && !defaultBrowse(lastLibrary.query)) || new URLSearchParams(location.search).has("trend")) return;
    const task = libraryCandidates(blank);
    firstIndex.current = task;
    void task.catch(() => {
      if (firstIndex.current === task) firstIndex.current = null;
    });
  }, [request]);
  const filteredIds = query.trend ? trends : undefined;
  const priceWindow = pricing ? stamp : 0;
  useEffect(() => {
    if (composing || !owner || (!query.sort && !query.keyword && !cabinetReady)) return;
    let active = true;
    const restoring = restore.current !== null;
    const previous = cache.current;
    const refresh = !previous || previous.query !== query || previous.retry !== retry || previous.stamp !== priceWindow || previous.trends !== filteredIds;
    const replace = refresh || restoring || page === 1;
    setState("loading");
    if (page === 1) setRows([]);
    async function prepare() {
      const generation = searchGeneration;
      const early = firstIndex.current;
      firstIndex.current = null;
      const initial = defaultBrowse(query);
      const pinned = restoring && !query.sort && !query.keyword ? order.current : undefined;
      const [result, prices] = await Promise.all([
        (initial && early) || libraryCandidates(query, filteredIds), priceWindow ? loadPriceOrder(priceWindow) : undefined,
      ]);
      if (pinned && pinned.length === result.facets.length) {
        const current = new Set(result.facets.map(row => row.id));
        if (pinned.every(id => current.delete(id))) {
          return { hints: result.hints, labels: prices?.labels, ids: pinned, kind: result.kind, lines: result.lines };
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
        trends: new Set(availableTrends.current),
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
      return { hints: result.hints, labels: prices?.labels, ids, kind: result.kind, lines: result.lines };
    }
    async function load() {
      const generation = searchGeneration;
      if (query.trend && filteredIds === undefined) return;
      if (query.trend && !filteredIds) throw Error("热门趋势暂不可用");
      if (refresh || !cache.current) cache.current = { query, retry, trends: filteredIds, stamp: priceWindow, task: prepare() };
      const { ids, kind, lines, labels, hints } = await cache.current.task;
      if (!active) return;
      setLines(lines);
      const pageIds = ids.slice(replace ? 0 : (page - 1) * KIT_PAGE_SIZE, page * KIT_PAGE_SIZE);
      // 推荐顺序取决于本机偏好和随机种子。与机体资料并行取本页封面，不阻塞文字。
      warmKitCovers(pageIds.slice(-KIT_PAGE_SIZE));
      const items = await kitsByIds(pageIds);
      if (!active) return;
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
  }, [request, query, composing, page, retry, filteredIds, priceWindow, loadPriceOrder, owner, cabinetReady, watch, owned]);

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
  <ExploreHeader kits />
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
          kits={rows} onPick={word => search(word)} />}
    </div>}
    <div className="lm-catalog-actions">
      <ScanCode found={keyword => { cache.current=null; setLines([]); setPage(1); setQuery({ ...blank, trend:query.trend, keyword }); }} />
      <Link className="lm-product-link" href="/kits/watch">想买清单</Link>
      <button type="button" className="lm-product-link" onClick={() => setSuggest(query.keyword)}>申请收录</button>
    </div>
    <div className="lm-library-controls">
      <ChoiceMenu compact label="厂商" value={query.brand} active={!!query.brand}
        options={[{value:"",label:"全部厂商"},...modelBrands]}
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
      <span role="status" className="lm-catalog-count">{state==="loading" ? "查询中…" : total ? "共 "+total+" 款" : ""}</span>
      <button className="lm-icon-btn lm-catalog-toggle" type="button" aria-label={grid?"切换到列表":"切换到图鉴"} onClick={()=>setGrid(!grid)}>
        {grid ? <IconRows size={19}/> : <IconGrid size={19}/>}
      </button>
    </div>
    <KitSearchTools library keyword={query.keyword} hints={state === "ready" ? hints : undefined}
      empty={state === "ready" && !total} literal={query.literal} onPick={word => search(word)}
      onLiteral={literal => { setTyping(false); setPage(1); setQuery({ ...query, literal }); }} />
    {state === "ready" && total > 0 && kind !== "exact" && <p className="lm-meta" role="status">
      {kind === "similar" ? "没有完全匹配的模型，以下是相近型号" : "没有相关型号，试试这些模型"}
    </p>}
    {!!priceWindow && <p className="lm-meta">按今日各平台最低参考价排序，暂无报价的型号排在最后</p>}
    {state==="error" && <p role="alert">暂时无法查询</p>}
    {state==="ready" && !total && <p role="status">{query.trend ? "没有符合条件的热门模型，试试取消「热门趋势」筛选" : "没有匹配的商品，试试其他名称或申请收录"}</p>}
    {state === "loading" && !rows.length && <div className="lm-library-grid" aria-hidden>{[1,2,3,4].map(i=><div className="lm-catalog-loading" key={i}/>)}</div>}
    <div ref={list} className="lm-library-grid">{rows.map((k,i) => <Card dateOrder={query.sort==="new" || query.sort==="old"} trend={trends?.includes(k.id)} quote={prices[k.id]} priority={i < 4} key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    {state === "error" && <Button variant="soft" onClick={() => setRetry(n => n + 1)}>重试</Button>}
    {state === "ready" && total > page * KIT_PAGE_SIZE && <Button block variant="soft" onClick={() => setPage(p => p + 1)}>加载更多</Button>}
    {suggest !== undefined && <RequestKit initial={suggest} close={() => setSuggest(undefined)} />}
  </main>
  </>;
}

export function KitDetail({ id, entry }: { id: string; entry?: CatalogNote }) {
  const [kit, setKit] = useState<Kit>();
  const similar = useSimilarKits(kit?.id === id ? id : undefined);
  const inspectPrice = useVisit(kit?.id === id ? "kit:"+id : undefined, kit ? kitFeatures(kit) : [], similar?.memory);
  const [message, setMessage] = useState("正在读取资料…");
  const [siblings, setSiblings] = useState<Kit[]>([]);
  const [open, setOpen] = useState(false);
  const [copied,setCopied] = useState("");
  const [added, setAdded] = useState(false);
  const { user, ready } = useAuth();
  const owned = useCabinetKits();
  useEffect(() => {
    let active = true;
    kitsByIds([id]).then(([item]) => {
      if (!active) return;
      if (!item) { setMessage("未找到这个商品版本"); return; }
      const title = entry?.title && entry.name === item.name && entry.brand === item.brand &&
        entry.sourceUrl === item.sourceUrl ? entry.title : undefined;
      setKit(title ? { ...item, localizedName: title } : item);
      if (item.machineCode) searchKits({ ...blank, machineCode:item.machineCode },1)
        .then(r => { if (active) setSiblings(r.items.filter(k => k.id !== id)); }).catch(() => {});
    }).catch(() => { if (active) setMessage("资料暂时无法加载，请刷新重试"); });
    return () => { active = false; };
  }, [id, entry]);
  const preview = useKitCover(kit);
  const info = preview?.info;
  if (!kit) return <main className="lm-page lm-library">
    {message==="正在读取资料…" && <div className="lm-catalog-loading lm-product-loading" aria-hidden />}
    <p role="status">{message}</p>
  </main>;
  const buy = purchase(kit);
  const scale = kit.scale || info?.scale;
  const sku = kit.productNo || info?.sku;
  const categories = kitLines(kit).filter(line=>line!=="其他系列");
  const lines = categories.join(" · ");
  const reference = kitReference(kit, categories, entry);
  const facts = [
    ["厂商",kit.brand], ["产品线",lines], ["作品系列", info?.series !== lines ? info?.series : ""], ["产品类型",kit.productType], ["比例",scale], ["成品尺寸",info?.size], ["材质",info?.material], ["制作规格",info?.finish], ["套装内容",info?.contents], ["原型师",info?.sculptor], ["适用年龄",info?.age], ["等级",kit.grade === "other" ? "" : kit.grade],
    ["机体编号", kit.machineCode], ["商品版本",kit.version], ["厂商品番",sku],
    ["包装条码", kit.jan], ["其他包装条码", kit.extraBarcodes], ["发售日", kit.releaseDate || info?.date], ["厂商标价", kit.priceJpy ? "" : info?.price],
    ["日本含税标价", kit.priceJpy ? Number(kit.priceJpy).toLocaleString("zh-CN") + " 日元" : ""],
    ["背景资料", reference && !reference.specific ? reference.text : ""],
    ["别名",kit.aliases],
  ].filter(([,v]) => v);
  const artPage = kitArtSource(kit)?.href;
  const sources = [["商品资料来源",kit.sourceUrl === artPage || kit.sourceUrl === reference?.url ? "" : kit.sourceUrl],["官方说明书",kit.manualUrl],["条码参考",kit.janUrl]];
  if (reference) sources.unshift([reference.label, reference.url]);
  const hasPhoto = !!(kit.imageUrl || kit.photos?.length);
  const hasSource = !!kitArtSource(kit);
  const badges = [kit.productType,kit.grade !== "other" && kit.grade,scale,kit.version && !kit.name.includes(kit.version) && kit.version].filter(Boolean);
  const inCabinet = added || owned.has(id);
  return <main className="lm-page lm-library lm-product" data-kit-reaction={kitLine(displayKitTitle(kit), scale, kit.grade)}>
    <QuoteReview id={id} name={kit.name} key={"quote:"+id} />
    <div className="lm-product-layout">
      <div className="lm-product-column">
      <section className="lm-product-summary">
        {(hasPhoto || preview) && <ProductGallery kit={kit} preview={preview} />}
        <header className="lm-product-title" data-kind={kit.productType}>
          <div className="lm-product-maker">
            <strong>{kit.brand || "模型资料库"}</strong>
            <div className="lm-product-shortcuts">
              {inCabinet && <Link href="/cabinet">已入柜 ›</Link>}
              {facts.length > 0 && <a href="#kit-spec">产品参数 <IconChevronRight size={14} /></a>}
            </div>
          </div>
          <h1>{displayKitTitle(kit)}</h1>
          {!!badges.length && <div className="lm-product-badges">{badges.map((b,i) => <span key={i}>{b}</span>)}</div>}
          {sku && !kit.name.includes(sku) && <small>品番　{sku}</small>}
          {(info?.size || info?.material || info?.contents) && <dl className="lm-kit-highlights">
            {info.size && <div><dt>尺寸</dt><dd>{info.size}</dd></div>}
            {info.material && <div><dt>材质</dt><dd>{info.material}</dd></div>}
            {info.contents && <div><dt>内含</dt><dd>{info.contents}</dd></div>}
          </dl>}
        </header>
        {!hasPhoto && !preview && hasSource && <ProductGallery kit={kit} />}
        <p className="lm-product-intro">{reference?.specific ? reference.text : kitIntroduction(kit, lines, info)}</p>
        <WishButton kit={kit} />
        <div className="lm-library-actions">
          {ready && !user ? <Link className="lm-btn lm-btn--primary" href={"/login?returnTo=/kits/"+id}>登录后入柜</Link> :
            <Button disabled={!ready} icon={<IconPlus size={17} />} onClick={() => setOpen(true)}>{inCabinet ? "再入一盒" : "加入展柜"}</Button>}
          <a className="lm-btn lm-btn--soft" href="#kit-buy">购买渠道</a>
          <a className="lm-btn lm-btn--soft lm-product-discuss" href="#lm-comments">参与评论</a>
        </div>
        {added && <Link role="status" href="/cabinet" className="lm-library-entry">已保存，查看展柜 →</Link>}
      </section>
      <KitCommunity id={id} />
      </div>
      <div className="lm-product-column">
      <KitPrices id={id} key={id} onInspect={inspectPrice} />
      <section id="kit-buy" className="lm-library-buy" tabIndex={-1}>
        <div className="lm-library-head">
          <h2>购买渠道</h2>
          <button type="button" className="lm-product-link" onClick={async () => setCopied(await copyText(buy.keyword) ? "已复制" : "请手动复制")}>
            <span aria-live="polite">{copied || "复制搜索词"}</span>
          </button>
        </div>
        <p>{buy.keyword}</p>
        <a className="lm-btn lm-btn--secondary" href={buy.href} target="_blank" rel="noopener noreferrer">
          <IconSearch size={17} />{buy.direct ? "查看拼多多商品 ↗" : "去拼多多搜同款 ↗"}
        </a>
        <div className="lm-prices-tabs">
          <a href={"https://s.taobao.com/search?q="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">淘宝搜同款 ↗</a>
          <a href={"https://search.jd.com/Search?keyword="+encodeURIComponent(buy.keyword)} target="_blank" rel="noopener noreferrer">京东搜同款 ↗</a>
        </div>
        <span className="lm-meta">下单前请核对版本、配件和预售状态。</span>
      </section>
      {(facts.length > 0 || sources.some(([,url]) => url)) && <section id="kit-spec" className="lm-product-panel lm-product-spec">
        <h2>产品参数</h2>
        <dl className="lm-library-facts">
          {facts.map(([key,v]) => <div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}
        </dl>
        {kit.jan && <p className="lm-meta">再版包装的条码可能不同。{kit.priceJpy && "日本官网标价仅供参考。"}</p>}
        <div className="lm-library-sources">
          {sources.map(([label,url]) => url?.startsWith("https://") && <a key={label} href={url} rel="noopener noreferrer" target="_blank">{label} ↗</a>)}
        </div>
      </section>}
      </div>
    </div>
    <ThreadSection key={kit.id} target="kit" postId={kit.id} />
    {!!siblings.length && <section><h2>同机体的其他版本</h2>
      <div className="lm-library-grid">{siblings.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    </section>}
    {/* 相似款可能晚于正文加载，放在末尾，避免挤动已定位的评论和购买入口。 */}
    <SimilarKits key={id} items={similar?.items} />
    {user && open && <AddItemSheet open ownerId={user.id} author={user.name} initialKit={kit} onAdded={() => setAdded(true)} onClose={() => setOpen(false)} />}
  </main>;
}
