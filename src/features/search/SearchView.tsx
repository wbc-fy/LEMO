"use client";
import { capabilities } from "@/lib/edition/capabilities";
import { toolSearch } from "@lemo/auth/navigation";
import { catalogAccess } from "@/lib/edition/access";

import { resumeScroll } from "@/features/feed/homeReturn";
import { MODPART_CATEGORY_KEYS } from "@/lib/config";
import { savesSearches } from "@/lib/searchPrivacy";

/**
 * 指南 02 全局搜索容器（/search）
 *
 * 分层：本文件只管状态与取数（防抖 65ms、URL 同步、分区独立分页与竞态），
 * 展示拆 SearchTabs / SearchResults；历史读写走 useSearchHistory，
 * URL/历史/客户端过滤的纯函数在 searchUtils（带单测）。
 *
 * 口径：
 * - 搜索范围：改件（名称/简介/适配机体）、笔记（标题/摘要/作者/标签）、
 *   用户（昵称/乐模号）、模型档案（资料库检索）及预拼装（静态包过滤）
 * - 无输入只显示本机历史（热门词无真实数据 → 不渲染假词）
 *
 * V3.1.5 搜索可靠性：
 * - **每个分组独立的请求代次**：换词/重试只作废自己那一路，改件筛选不打断其它分组；
 * - 清空搜索词时作废全部在途请求（旧响应不得把结果写回空搜索页）；
 * - 结果、页码、错误态都带**当前查询条件**，渲染层再校验一次归属；
 * - 分页用 API 返回的 page/totalPages 推进，失败不推进页码（避免重复读同一页）；
 * - 严格接口（strict）区分"真的没有"与"请求失败"，失败保留已加载结果 + 重试入口。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import SearchInput from "@/components/ui/SearchInput";
import SearchTabs from "@/features/search/SearchTabs";
import dynamic from "next/dynamic";
import SearchStart from "@/features/search/SearchStart";
import DiscoveryTools, { type DiscoveryMode } from "./DiscoveryTools";
import SearchSuggest from "@/features/search/SearchSuggest";
import type { SearchUserState, SearchNoteState, SearchPartState } from "@/features/search/SearchResults";
import { useSearchHistory } from "@/features/search/useSearchHistory";
import { useSearchExit } from "./useSearchExit";
import { KitSearchTools } from "./KitSearchTools";
import { CatalogStatus } from "@/features/kits/SiteKitLinks";
import { useCatalogReader, useCatalogState } from "@/features/kits/useSiteCatalog";
import { useKitResults } from "./useKitResults";
import { usePartTarget } from "./usePartTarget";
import PartTarget from "./PartTarget";
import SearchConditions from "./SearchConditions";
import { searchIntent, userKeyword } from "@/lib/searchIntent";
import {
  filterSearchModels,
  parseSearchUrl,
  SEARCH_STATE_KEY,
  type SearchTab,
} from "@/features/search/searchUtils";
import { searchUsersPage, listModPartsPage, searchPostsPaged } from "@/lib/api";
import type { BuildModelSummary, Post } from "@/lib/types";

// 空搜索页只展示历史和发现工具。输入关键词后再加载各类结果卡片，取数仍由本页并行发起。
const SearchResults = dynamic(() => import("./SearchResults"), {
  loading: () => <p role="status">正在加载搜索结果…</p>,
});

const PARTS_PER_PAGE = 24;
const NOTES_PER_PAGE = 10;
const USERS_PER_PAGE = 20;

function emptyParts(query: string, category: string, loading = false): SearchPartState {
  return {
    items: [],
    total: 0,
    page: 0,
    totalPages: 0,
    loading,
    loadingMore: false,
    error: false,
    query,
    category,
  };
}
function emptyNotes(query: string, loading = false): SearchNoteState {
  return { items: [], total: 0, page: 0, totalPages: 0, loading, loadingMore: false, error: false, query };
}
function emptyUsers(query: string, loading = false): SearchUserState {
  return { items: [], total: 0, page: 0, totalPages: 0, loading, loadingMore: false, error: false, query };
}

export default function SearchView({ models, initialTab = "all" }: { models: BuildModelSummary[]; initialTab?: SearchTab }) {
  if (!capabilities.communitySearch && !toolSearch(initialTab)) initialTab = "all";
  const beforeBack = useSearchExit(initialTab);
  const [composing, setComposing] = useState(false);
  const [input, setInput] = useState("");
  /* 联想面板只在用户真的打字时展开：带 ?q= 落地时不弹（否则会盖住结果首屏） */
  const [suggestOpen, setSuggestOpen] = useState(false);
  // 每个词只加载打开过的分区。切回已浏览分区时保留分页和筛选。
  const [{ query, tab, tabs: opened }, setSearch] = useState({ query: "", tab: initialTab, tabs: [initialTab] });
  const [mode, setMode] = useState<DiscoveryMode>("");
  // 语义描述不进入普通查询、联想、URL 或历史，切回时还原原词。
  const [description, setDescription] = useState("");
  const [semanticQuery, setSemanticQuery] = useState("");
  const tabs = mode ? [] : opened;
  const [literal, setLiteral] = useState(false);
  function setQuery(next: string) {
    if (next !== query) setLiteral(false);
    setSearch(prev => prev.query === next ? prev : { query: next, tab: prev.tab, tabs: [prev.tab] });
  }
  function setTab(next: SearchTab) {
    if (!capabilities.communitySearch && !toolSearch(next)) return;
    setSearch(prev => ({ ...prev, tab: next, tabs: prev.tabs.includes(next) ? prev.tabs : [...prev.tabs, next] }));
  }
  const visible = (key: SearchTab) => (capabilities.communitySearch || toolSearch(key)) && (tab === "all" || key === tab);
  const intent = useMemo(() => searchIntent(query), [query]);
  // 预算和发售日只约束模型。其他分区仍可单独打开进行原词检索。
  const requested = (key: SearchTab) => (capabilities.communitySearch || toolSearch(key)) &&
    (tabs.includes(key) || (tabs.includes("all") && (!intent.filter || key === "models")));
  const partsQuery = requested("parts") ? query : "";
  const notesQuery = requested("notes") ? query : "";
  const usersQuery = requested("users") ? query : "";
  const modelsQuery = requested("models") ? query : "";
  /* 分组各自的重试轮次：只有被点的那一路会重新取数 */
  const [attempt, setAttempt] = useState({ parts: 0, notes: 0, users: 0 });
  const { history, remember, clear, remove } = useSearchHistory();

  // 只订阅一次当前授权目录。联想、模型档案和按机体找配件都基于同一份可见快照。
  const kitQuery = modelsQuery || (intent.filter ? "" : partsQuery);
  const enabled = catalogAccess.siteCatalog && !!kitQuery;
  const readCatalog = useCatalogReader();
  const catalog = useCatalogState(enabled ? readCatalog : null);
  const site = catalog.value?.length ? catalog.value : undefined;
  const kits = useKitResults(kitQuery, literal, site);
  const target = usePartTarget(intent.filter ? "" : partsQuery || modelsQuery, kits, catalog.loading || catalog.failed);
  const kitId = target.selected?.id;
  const partKeyword = kitId ? target.accessory : partsQuery;
  const partKey = partsQuery && kitId ? JSON.stringify([partsQuery, kitId]) : partsQuery;
  const [partState, setParts] = useState<SearchPartState>(() => emptyParts("", ""));
  // 选择版本也会改变翻页归属。展示层仍使用搜索框原词，避免关联结果串到其他版本。
  const parts = useMemo(() => partState.query !== partKey ? emptyParts("", "", true) : {
    ...partState, query: partsQuery,
    items: !target.candidates.length ? partState.items : partState.items.map(part => ({
      ...part, searchFit: !kitId ? "关键词匹配" : part.kitIds.includes(kitId) ? "指定型号" : "系列通用",
    })),
  }, [partKey, partState, partsQuery, target.candidates.length, kitId]);
  const [notes, setNotes] = useState<SearchNoteState>(() => emptyNotes(""));
  const [users, setUsers] = useState<SearchUserState>(() => emptyUsers(""));
  /* 改件作品的小筛选（概念图「筛选 ⌄」）：只作用于改件结果，不打断其它分组 */
  const [partCategory, setPartCategory] = useState("");

  const seq = useRef({ parts: 0, notes: 0, users: 0 });

  /* 点页面其它地方收起联想：用 click 而不是 blur/pointerdown。
     面板在文档流里，一收起下面的内容就整体上移；在按下的那一帧收，
     鼠标抬起时命中的已经不是同一个元素（tab 会点不动、结果链接会点空）。 */
  useEffect(() => {
    if (!suggestOpen) return;
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".lm-search-page__suggest, .lm-search-page__form")) return;
      setSuggestOpen(false);
    };
    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, [suggestOpen]);

  /* 挂载：URL 优先（?q=&tab=），无 URL 时恢复上次会话的滚动位 */
  useEffect(() => {
    const { q, tab: urlTab } = parseSearchUrl(window.location.search);
    setSearch({ query: q, tab: urlTab, tabs: [urlTab] });
    setInput(q);
    try {
      if (!savesSearches()) return;
      const raw = window.sessionStorage.getItem(SEARCH_STATE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { scroll?: number; query?: string; tab?: SearchTab; category?: string };
        if (typeof saved.scroll === "number" && q && saved.query === q && saved.tab === urlTab) {
          if (saved.category) {
            if (!MODPART_CATEGORY_KEYS.includes(saved.category)) return;
            setPartCategory(saved.category);
          }
          if (saved.scroll > 0) return resumeScroll(saved.scroll);
        }
      }
    } catch {
      /* 本机存储不可用时正常打开 */
    }
  }, []);

  /* 卸载：记住滚动位（返回搜索页可继续浏览） */
  useEffect(() => {
    if (!query || mode) return;
    let y = window.scrollY;
    const track = () => { if (location.pathname === "/search") y = window.scrollY; };
    window.addEventListener("scroll", track, { passive: true });
    const save = () => {
      try {
        if (!savesSearches()) return;
        window.sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({ query, tab, category: partCategory, scroll: y }));
      } catch {
        /* 隐私模式忽略 */
      }
    };
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", track);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [query, tab, partCategory, mode]);

  /* 语义模式需对照整库特征，等短句输完再查询。 */
  useEffect(() => {
    if (composing) return;
    if (mode === "text") {
      const timer = setTimeout(() => setSemanticQuery(description.trim()), 360);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      if (input.trim() !== query) setPartCategory("");
      setQuery(input.trim());
    }, 65);
    return () => clearTimeout(timer);
  }, [input, composing, query, mode, description]);

  /* 提交后同步 URL（不新增历史栈：返回键应回上一页，而不是在搜索态里倒退） */
  useEffect(() => {
    if (mode) return;
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (tab !== "all") params.set("tab", tab);
    const next = `/search${params.toString() ? `?${params}` : ""}`;
    if (location.pathname === "/search" && next !== location.pathname + location.search) {
      window.history.replaceState({ ...window.history.state }, "", next);
    }
  }, [query, tab, mode]);

  /* ---- 改件：受查询词 + 筛选 + 重试影响（改筛选只重取这一组） ---- */
  useEffect(() => {
    const q = partKey;
    const category = partCategory;
    const my = ++seq.current.parts;
    if (!q) {
      setParts(emptyParts("", ""));
      return;
    }
    setParts(emptyParts(q, category, true));
    void listModPartsPage({ page: 1, perPage: PARTS_PER_PAGE, keyword: partKeyword, kitId, category, relevance: true, strict: true })
      .then((res) => {
        if (my !== seq.current.parts) return;
        setParts({
          items: res.parts,
          total: res.totalItems,
          page: res.page,
          totalPages: Math.max(1, res.totalPages),
          loading: false,
          loadingMore: false,
          error: false,
          query: q,
          category,
        });
      })
      .catch(() => {
        if (my !== seq.current.parts) return;
        setParts({ ...emptyParts(q, category), error: true });
      });
  }, [partKey, partKeyword, kitId, partCategory, attempt.parts]);

  /* ---- 笔记 ---- */
  useEffect(() => {
    const q = notesQuery;
    const my = ++seq.current.notes;
    if (!q) {
      setNotes(emptyNotes(""));
      return;
    }
    setNotes(emptyNotes(q, true));
    void searchPostsPaged({ keyword: q, page: 1, perPage: NOTES_PER_PAGE, strict: true })
      .then((res) => {
        if (my !== seq.current.notes) return;
        setNotes({
          items: res.posts,
          total: res.totalItems,
          page: res.page,
          totalPages: Math.max(1, res.totalPages),
          loading: false,
          loadingMore: false,
          error: false,
          query: q,
        });
      })
      .catch(() => {
        if (my !== seq.current.notes) return;
        setNotes({ ...emptyNotes(q), error: true });
      });
  }, [notesQuery, attempt.notes]);

  /* ---- 用户 + 代表作（代表作失败只影响缩略图） ---- */
  useEffect(() => {
    const q = usersQuery;
    const my = ++seq.current.users;
    if (!q) {
      setUsers(emptyUsers(""));
      return;
    }
    setUsers(emptyUsers(q, true));
    /* V3.1.6：用户分组走服务端聚合（关键词/排序/分页在 SQL 完成），
       第一页只取 20 条，其余按需翻页；代表作随响应带回，无 N+1。 */
    void searchUsersPage({ page: 1, perPage: USERS_PER_PAGE, keyword: userKeyword(q), sort: "recommend", strict: true })
      .then((res) => {
        if (my !== seq.current.users) return;
        setUsers({
          items: res.users,
          total: res.totalItems,
          page: res.page,
          totalPages: Math.max(1, res.totalPages),
          loading: false,
          loadingMore: false,
          error: false,
          query: q,
        });
      })
      .catch(() => {
        if (my !== seq.current.users) return;
        setUsers({ ...emptyUsers(q), error: true });
      });
  }, [usersQuery, attempt.users]);

  const filteredModels = useMemo(() => intent.filter ? [] : filterSearchModels(models, modelsQuery), [models, modelsQuery, intent]);

  const suggestions = useMemo(() => {
    const prefix = input.trim().toLowerCase();
    if (!prefix || composing || mode) return [];
    const names = filterSearchModels(models, prefix).map(model => model.name);
    const current = visible("models") && input.trim() === kits.query ? kits.hints : undefined;
    const completions = current?.filters.map(term => (current.correction || input.trim()) + " " + term) ?? [];
    return [...new Set([...completions, ...history, ...names])].filter(word =>
      word.toLowerCase() !== prefix && word.toLowerCase().includes(prefix)).slice(0, 5);
  }, [input, composing, history, models, kits.hints, kits.query, tab, mode]);

  function submit() {
    if (composing) return;
    if (mode !== "text") setMode("");
    const next = (mode === "text" ? description : input).trim();
    if (next) pickHistory(next);
  }

  function pickHistory(word: string) {
    if (mode === "text") {
      setDescription(word);
      setSemanticQuery(word);
    } else {
      if (word !== query) setPartCategory("");
      setInput(word);
      setQuery(word);
      remember(word);
    }
    setSuggestOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function clearAll() {
    setPartCategory("");
    setInput("");
    setQuery("");
  }

  function loadMoreParts() {
    /* 统一有效性校验：首次加载中、翻页中、条件已变都不允许再发翻页请求 */
    if (!query || parts.loading || parts.loadingMore) return;
    if (parts.query !== query || parts.category !== partCategory) return;
    const q = partKey;
    const category = partCategory;
    const nextPage = parts.page + 1;
    if (nextPage > parts.totalPages) return;
    const my = ++seq.current.parts;
    setParts((prev) => ({ ...prev, loadingMore: true, error: false }));
    void listModPartsPage({ page: nextPage, perPage: PARTS_PER_PAGE, keyword: partKeyword, kitId, category, relevance: true, strict: true })
      .then((res) => {
        if (my !== seq.current.parts) return;
        setParts((prev) => {
          if (prev.query !== q || prev.category !== category) return prev;
          const seen = new Set(prev.items.map((p) => p.id));
          return {
            ...prev,
            items: [...prev.items, ...res.parts.filter((p) => !seen.has(p.id))],
            total: res.totalItems,
            page: res.page,
            totalPages: Math.max(1, res.totalPages),
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
      })
      .catch(() => {
        if (my !== seq.current.parts) return;
        /* 失败不推进页码：保留已加载结果，重试仍读同一页 */
        setParts((prev) =>
          prev.query === q && prev.category === category ? { ...prev, loadingMore: false, error: true } : prev
        );
      });
  }

  function loadMoreUsers() {
    if (!query || users.loading || users.loadingMore) return;
    if (users.query !== query) return;
    const nextPage = users.page + 1;
    if (nextPage > users.totalPages) return;
    const q = query;
    const my = ++seq.current.users;
    setUsers((prev) => ({ ...prev, loadingMore: true, error: false }));
    void searchUsersPage({ page: nextPage, perPage: USERS_PER_PAGE, keyword: userKeyword(q), sort: "recommend", strict: true })
      .then((res) => {
        if (my !== seq.current.users) return;
        setUsers((prev) => {
          if (prev.query !== q) return prev;
          const seen = new Set(prev.items.map((d) => d.id));
          return {
            ...prev,
            items: [...prev.items, ...res.users.filter((d) => !seen.has(d.id))],
            total: res.totalItems,
            page: res.page,
            totalPages: Math.max(1, res.totalPages),
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
      })
      .catch(() => {
        if (my !== seq.current.users) return;
        /* 失败不推进页码：保留已加载结果，重试仍读同一页 */
        setUsers((prev) => (prev.query === q ? { ...prev, loadingMore: false, error: true } : prev));
      });
  }

  function loadMoreNotes() {
    if (!query || notes.loading || notes.loadingMore) return;
    if (notes.query !== query) return;
    const q = query;
    const nextPage = notes.page + 1;
    if (nextPage > notes.totalPages) return;
    const my = ++seq.current.notes;
    setNotes((prev) => ({ ...prev, loadingMore: true, error: false }));
    void searchPostsPaged({ keyword: q, page: nextPage, perPage: NOTES_PER_PAGE, strict: true })
      .then((res) => {
        if (my !== seq.current.notes) return;
        setNotes((prev) => {
          if (prev.query !== q) return prev;
          const seen = new Set(prev.items.map((p) => p.id));
          return {
            ...prev,
            items: [...prev.items, ...res.posts.filter((p) => !seen.has(p.id))],
            total: res.totalItems,
            page: res.page,
            totalPages: Math.max(1, res.totalPages),
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
      })
      .catch(() => {
        if (my !== seq.current.notes) return;
        setNotes((prev) => (prev.query === q ? { ...prev, loadingMore: false, error: true } : prev));
      });
  }

  /* 结果摘要：保留旧口径（只统计当前可见的分组），拆成可对齐的小段而不是一行长句 */
  const summaryItems = ([
    ["parts", "改件", parts],
    ["notes", "笔记", notes],
    ["users", "用户", users],
  ] as const)
    .filter(([key]) => visible(key) && !(tab === "all" && intent.filter))
    .map(([, label, state]) => ({
      label,
      value: state.query !== query || state.loading
        ? "搜索中"
        : state.error && !state.items.length ? "暂不可用" : String(state.total),
    }));
  const partial = kits.snapshot?.partial || target.partial;
  const incomplete = catalog.loading || catalog.failed || partial;
  const kitLabel = kits.kind === "similar" ? "相近模型" : kits.kind === "suggested" ? "推荐模型" : "模型";

  return (
    <>
      {/* 搜索页自带输入框：顶栏的全局搜索在这里是重复控件（桌面端会出现两个搜索框） */}
      <TopBar className="lm-search-header" title="搜索" showBack onBeforeBack={beforeBack} hideGlobalSearch>
        <button type="button" className="lm-search-page__submit" onClick={submit}>
          搜索
        </button>
      </TopBar>
      <div className="lm-page lm-search-page">
        <form
          className="lm-search-page__form"
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          onKeyDown={(event) => {
            /* Esc 收起联想面板，搜索词不动 */
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              setSuggestOpen(false);
            }
          }}
        >
          <SearchInput
            value={mode === "text" ? description : input}
            onChange={(value) => {
              if (mode === "text") setDescription(value);
              else { setInput(value); setMode(""); }
              setSuggestOpen(mode !== "text");
            }}
            placeholder={mode === "text" ? "描述想找的模型，例如白毛猫耳机娘" : !capabilities.communitySearch ? "搜索改件、模型" : "搜索改件、用户、笔记、模型"}
            ariaLabel="搜索"
            autoFocus
          />
        </form>
        {/* 分区 tab 在联想块之上：输入时 tab 行不位移、也不会被遮住（点得到、位置稳定） */}
        <SearchTabs
          tab={tab}
          onChange={(next) => {
            setSuggestOpen(false);
            setMode("");
            setTab(next);
          }}
        />
        {/* 输入法组合中不弹面板：这时 input 里是拼音，列出「搜索「gao」」只会误导 */}
        {!mode && suggestOpen && !composing && input.trim() ? (
          <SearchSuggest keyword={input} items={suggestions} onPick={pickHistory}
            kits={visible("models") && kits.query === input.trim() ? kits.items : []} onOpen={() => remember(input.trim())} />
        ) : null}

        <DiscoveryTools mode={mode} onChange={next => {
          setSuggestOpen(false);
          if (next === "text") {
            setDescription(input);
            setSemanticQuery(input.trim() === query ? query : "");
          }
          setMode(next);
        }}
          keyword={composing || description.trim() !== semanticQuery ? "" : semanticQuery} onPick={pickHistory} />
        {mode ? null : !query ? (
          <SearchStart history={history} onPick={pickHistory} onRemove={remove} onClear={clear} />
        ) : (
          /* 点任一结果 = 完成一次搜索：离开前把当前词写进本机历史（提交按钮之外的第二条入口） */
          <div onClickCapture={event => {
            if ((event.target as Element).closest("a[href]")) remember(query);
          }}>
            <p className="lm-search-page__summary" role="status">
              <span className="lm-search-page__summary-item lm-search-page__summary-query">「{query}」</span>
              {summaryItems.map((item) => (
                <span key={item.label} className="lm-search-page__summary-item">
                  <span className="lm-search-page__summary-sep" aria-hidden>·</span>
                  {item.label} <b>{item.value}</b>
                </span>
              ))}
              {visible("models") ? (
                <span className="lm-search-page__summary-item">
                  <span className="lm-search-page__summary-sep" aria-hidden>·</span>
                  {kitLabel} <b>{catalog.loading ? "搜索中" : incomplete ? "部分暂不可用" : kits.page ? kits.total : kits.error ? "暂不可用" : "搜索中"}</b>
                </span>
              ) : null}
              {visible("models") && filteredModels.length > 0 ? (
                <span className="lm-search-page__summary-item">
                  <span className="lm-search-page__summary-sep" aria-hidden>·</span>
                  预拼装 <b>{filteredModels.length}</b>
                </span>
              ) : null}
            </p>
            {visible("models") && !composing && input.trim() === query && <SearchConditions intent={intent}
              onChange={word => {
                setPartCategory("");
                setInput(word);
                setQuery(word);
                setSuggestOpen(false);
              }} />}
            {visible("models") && !intent.filter && !composing && input.trim() === query && <KitSearchTools keyword={query} hints={kits.hints} literal={literal}
              empty={!incomplete && !!kits.page && !kits.total && !kits.error && !filteredModels.length && !target.candidates.length}
              onPick={pickHistory} onLiteral={enabled => { setLiteral(enabled); setSuggestOpen(false); }} />}
            {(visible("models") || visible("parts")) && <PartTarget target={target} modelsOnly={tab === "models"}
              onPick={id => {
                target.pick(id);
                setSuggestOpen(false);
                if (tab === "models") setTab("parts");
              }} />}
            {(visible("models") || visible("parts")) && <>
              <CatalogStatus state={catalog} />
              {partial && <p role="alert" className="lm-meta">
                部分型号或报价暂不可用 <button type="button" className="lm-search-page__more" onClick={() => {
                  if (site || catalog.failed) catalog.retry();
                  else {
                    if (kits.snapshot?.partial) kits.retry();
                    if (target.partial) target.retry();
                  }
                }}>重试</button>
              </p>}
            </>}
            <SearchResults
              catalogIncomplete={incomplete}
              selectedKit={!!kitId}
              tab={tab}
              query={query}
              models={filteredModels}
              kits={kits}
              parts={parts}
              notes={notes}
              users={users}
              partCategory={partCategory}
              onPartCategory={setPartCategory}
              onSeeMore={setTab}
              onLoadMoreParts={loadMoreParts}
              onLoadMoreNotes={loadMoreNotes}
              onRetryParts={() => setAttempt((prev) => ({ ...prev, parts: prev.parts + 1 }))}
              onRetryNotes={() => setAttempt((prev) => ({ ...prev, notes: prev.notes + 1 }))}
              onLoadMoreUsers={loadMoreUsers}
              onRetryUsers={() => setAttempt((prev) => ({ ...prev, users: prev.users + 1 }))}
              onClear={clearAll}
            />
          </div>
        )}
      </div>
    </>
  );
}
