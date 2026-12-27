"use client";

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
 *   设计师（昵称/乐模号）、模型档案（资料库检索）及预拼装（静态包过滤）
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
import SearchResults from "@/features/search/SearchResults";
import SearchStart from "@/features/search/SearchStart";
import SearchSuggest from "@/features/search/SearchSuggest";
import type { SearchDesignerState, SearchNoteState, SearchPartState } from "@/features/search/SearchResults";
import { useSearchHistory } from "@/features/search/useSearchHistory";
import { useSearchExit } from "./useSearchExit";
import { KitSearchTools } from "./KitSearchTools";
import { useKitResults } from "./useKitResults";
import { usePartTarget } from "./usePartTarget";
import PartTarget from "./PartTarget";
import {
  filterSearchModels,
  parseSearchUrl,
  SEARCH_STATE_KEY,
  type SearchTab,
} from "@/features/search/searchUtils";
import { listDesignersPage, listModPartsPage, searchPostsPaged } from "@/lib/api";
import type { BuildModelSummary, ModPart, Post } from "@/lib/types";

const PARTS_PER_PAGE = 24;
const NOTES_PER_PAGE = 10;
const DESIGNERS_PER_PAGE = 20;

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
function emptyDesigners(query: string, loading = false): SearchDesignerState {
  return { items: [], total: 0, page: 0, totalPages: 0, loading, loadingMore: false, error: false, query };
}

export default function SearchView({ models, initialTab = "all" }: { models: BuildModelSummary[]; initialTab?: SearchTab }) {
  const beforeBack = useSearchExit(initialTab);
  const [composing, setComposing] = useState(false);
  const [input, setInput] = useState("");
  /* 联想面板只在用户真的打字时展开：带 ?q= 落地时不弹（否则会盖住结果首屏） */
  const [suggestOpen, setSuggestOpen] = useState(false);
  // 每个词只加载打开过的分区。切回已浏览分区时保留分页和筛选。
  const [{ query, tab, tabs }, setSearch] = useState({ query: "", tab: initialTab, tabs: [initialTab] });
  const [literal, setLiteral] = useState(false);
  function setQuery(next: string) {
    if (next !== query) setLiteral(false);
    setSearch(prev => prev.query === next ? prev : { query: next, tab: prev.tab, tabs: [prev.tab] });
  }
  function setTab(next: SearchTab) {
    setSearch(prev => ({ ...prev, tab: next, tabs: prev.tabs.includes(next) ? prev.tabs : [...prev.tabs, next] }));
  }
  const visible = (key: SearchTab) => tab === "all" || key === tab;
  const requested = (key: SearchTab) => tabs.includes("all") || tabs.includes(key);
  const partsQuery = requested("parts") ? query : "";
  const notesQuery = requested("notes") ? query : "";
  const designersQuery = requested("designers") ? query : "";
  const modelsQuery = requested("models") ? query : "";
  /* 分组各自的重试轮次：只有被点的那一路会重新取数 */
  const [attempt, setAttempt] = useState({ parts: 0, notes: 0, designers: 0 });
  const { history, remember, clear, remove } = useSearchHistory();

  const kits = useKitResults(modelsQuery || partsQuery, literal);
  const target = usePartTarget(partsQuery || modelsQuery, kits);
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
  const [designers, setDesigners] = useState<SearchDesignerState>(() => emptyDesigners(""));
  const [designerWorks, setDesignerWorks] = useState<{ query: string; byId: Record<string, ModPart[]> }>({
    query: "",
    byId: {},
  });
  /* 改件作品的小筛选（概念图「筛选 ⌄」）：只作用于改件结果，不打断其它分组 */
  const [partCategory, setPartCategory] = useState("");

  const seq = useRef({ parts: 0, notes: 0, designers: 0, works: 0 });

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
    if (!query) return;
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
  }, [query, tab, partCategory]);

  /* 输入防抖 65ms → 查询词 */
  useEffect(() => {
    if (composing) return;
    const timer = setTimeout(() => {
      if (input.trim() !== query) setPartCategory("");
      setQuery(input.trim());
    }, 65);
    return () => clearTimeout(timer);
  }, [input, composing, query]);

  /* 提交后同步 URL（不新增历史栈：返回键应回上一页，而不是在搜索态里倒退） */
  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (tab !== "all") params.set("tab", tab);
    const next = `/search${params.toString() ? `?${params}` : ""}`;
    if (location.pathname === "/search" && next !== location.pathname + location.search) {
      window.history.replaceState({ ...window.history.state }, "", next);
    }
  }, [query, tab]);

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

  /* ---- 设计师 + 代表作（代表作失败只影响缩略图） ---- */
  useEffect(() => {
    const q = designersQuery;
    const my = ++seq.current.designers;
    seq.current.works += 1;
    if (!q) {
      setDesigners(emptyDesigners(""));
      setDesignerWorks({ query: "", byId: {} });
      return;
    }
    setDesigners(emptyDesigners(q, true));
    setDesignerWorks({ query: q, byId: {} });
    /* V3.1.6：设计师分组走服务端聚合（关键词/排序/分页在 SQL 完成），
       第一页只取 20 条，其余按需翻页；代表作随响应带回，无 N+1。 */
    void listDesignersPage({ page: 1, perPage: DESIGNERS_PER_PAGE, keyword: q, sort: "recommend", strict: true })
      .then((res) => {
        if (my !== seq.current.designers) return;
        const byId: Record<string, ModPart[]> = {};
        for (const entry of res.designers) byId[entry.id] = entry.works.slice(0, 4);
        setDesigners({
          items: res.designers,
          total: res.totalItems,
          page: res.page,
          totalPages: Math.max(1, res.totalPages),
          loading: false,
          loadingMore: false,
          error: false,
          query: q,
        });
        setDesignerWorks({ query: q, byId });
      })
      .catch(() => {
        if (my !== seq.current.designers) return;
        setDesigners({ ...emptyDesigners(q), error: true });
      });
  }, [designersQuery, attempt.designers]);

  const filteredModels = useMemo(() => filterSearchModels(models, modelsQuery), [models, modelsQuery]);

  const suggestions = useMemo(() => {
    const prefix = input.trim().toLowerCase();
    if (!prefix || composing) return [];
    const names = filterSearchModels(models, prefix).map(model => model.name);
    const current = visible("models") && input.trim() === kits.query ? kits.hints : undefined;
    const completions = current?.filters.map(term => (current.correction || input.trim()) + " " + term) ?? [];
    return [...new Set([...completions, ...history, ...names])].filter(word =>
      word.toLowerCase() !== prefix && word.toLowerCase().includes(prefix)).slice(0, 5);
  }, [input, composing, history, models, kits.hints, kits.query, tab]);

  function submit() {
    if (composing) return;
    const next = input.trim();
    if (!next) return;
    if (next !== query) setPartCategory("");
    setQuery(next);
    remember(next);
    setSuggestOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function pickHistory(word: string) {
    setPartCategory("");
    setInput(word);
    setQuery(word);
    remember(word);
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

  function loadMoreDesigners() {
    if (!query || designers.loading || designers.loadingMore) return;
    if (designers.query !== query) return;
    const nextPage = designers.page + 1;
    if (nextPage > designers.totalPages) return;
    const q = query;
    const my = ++seq.current.designers;
    setDesigners((prev) => ({ ...prev, loadingMore: true, error: false }));
    void listDesignersPage({ page: nextPage, perPage: DESIGNERS_PER_PAGE, keyword: q, sort: "recommend", strict: true })
      .then((res) => {
        if (my !== seq.current.designers) return;
        setDesigners((prev) => {
          if (prev.query !== q) return prev;
          const seen = new Set(prev.items.map((d) => d.id));
          return {
            ...prev,
            items: [...prev.items, ...res.designers.filter((d) => !seen.has(d.id))],
            total: res.totalItems,
            page: res.page,
            totalPages: Math.max(1, res.totalPages),
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
        setDesignerWorks((prev) => {
          if (prev.query !== q) return prev;
          const byId = { ...prev.byId };
          for (const entry of res.designers) byId[entry.id] = entry.works.slice(0, 4);
          return { query: q, byId };
        });
      })
      .catch(() => {
        if (my !== seq.current.designers) return;
        /* 失败不推进页码：保留已加载结果，重试仍读同一页 */
        setDesigners((prev) => (prev.query === q ? { ...prev, loadingMore: false, error: true } : prev));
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
    ["designers", "设计师", designers],
  ] as const)
    .filter(([key]) => visible(key))
    .map(([, label, state]) => ({
      label,
      value: state.query !== query || state.loading
        ? "搜索中"
        : state.error && !state.items.length ? "暂不可用" : String(state.total),
    }));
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
            value={input}
            onChange={(value) => {
              setInput(value);
              setSuggestOpen(true);
            }}
            placeholder="搜索改件、设计师、笔记、模型"
            ariaLabel="搜索"
            autoFocus
          />
        </form>
        {/* 分区 tab 在联想块之上：输入时 tab 行不位移、也不会被遮住（点得到、位置稳定） */}
        <SearchTabs
          tab={tab}
          onChange={(next) => {
            setSuggestOpen(false);
            setTab(next);
          }}
        />
        {/* 输入法组合中不弹面板：这时 input 里是拼音，列出「搜索「gao」」只会误导 */}
        {suggestOpen && !composing && input.trim() ? (
          <SearchSuggest keyword={input} items={suggestions} onPick={pickHistory}
            kits={visible("models") && kits.query === input.trim() ? kits.items : []} onOpen={() => remember(input.trim())} />
        ) : null}

        {!query ? (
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
                  {kitLabel} <b>{kits.page ? kits.total : kits.error ? "暂不可用" : "搜索中"}</b>
                </span>
              ) : null}
              {visible("models") && filteredModels.length > 0 ? (
                <span className="lm-search-page__summary-item">
                  <span className="lm-search-page__summary-sep" aria-hidden>·</span>
                  预拼装 <b>{filteredModels.length}</b>
                </span>
              ) : null}
            </p>
            {visible("models") && !composing && input.trim() === query && <KitSearchTools keyword={query} hints={kits.hints} literal={literal}
              empty={!!kits.page && !kits.total && !kits.error && !filteredModels.length && !target.candidates.length}
              onPick={pickHistory} onLiteral={enabled => { setLiteral(enabled); setSuggestOpen(false); }} />}
            {(visible("models") || visible("parts")) && <PartTarget target={target} modelsOnly={tab === "models"}
              onPick={id => {
                target.pick(id);
                setSuggestOpen(false);
                if (tab === "models") setTab("parts");
              }} />}
            <SearchResults
              tab={tab}
              query={query}
              models={filteredModels}
              kits={kits}
              parts={parts}
              notes={notes}
              designers={designers}
              designerWorks={designerWorks.query === query ? designerWorks.byId : {}}
              partCategory={partCategory}
              onPartCategory={setPartCategory}
              onSeeMore={setTab}
              onLoadMoreParts={loadMoreParts}
              onLoadMoreNotes={loadMoreNotes}
              onRetryParts={() => setAttempt((prev) => ({ ...prev, parts: prev.parts + 1 }))}
              onRetryNotes={() => setAttempt((prev) => ({ ...prev, notes: prev.notes + 1 }))}
              onLoadMoreDesigners={loadMoreDesigners}
              onRetryDesigners={() => setAttempt((prev) => ({ ...prev, designers: prev.designers + 1 }))}
              onClear={clearAll}
            />
          </div>
        )}
      </div>
    </>
  );
}
