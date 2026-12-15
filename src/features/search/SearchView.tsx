"use client";

import { savesSearches } from "@/lib/searchPrivacy";

/**
 * 指南 02 全局搜索容器（/search）
 *
 * 分层：本文件只管状态与取数（防抖 300ms、URL 同步、分区独立分页与竞态），
 * 展示拆 SearchTabs / SearchResults；历史读写走 useSearchHistory，
 * URL/历史/客户端过滤的纯函数在 searchUtils（带单测）。
 *
 * 口径：
 * - 搜索范围：改件（名称/简介/适配机体）、笔记（标题/摘要/作者/标签）、
 *   设计师（昵称/乐模号）、模型（名称/系列/品类，静态目录客户端过滤）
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
import type { SearchDesignerState, SearchNoteState, SearchPartState } from "@/features/search/SearchResults";
import { useSearchHistory } from "@/features/search/useSearchHistory";
import {
  filterSearchDesigners,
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

export default function SearchView({ models }: { models: BuildModelSummary[] }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<SearchTab>("all");
  /* 分组各自的重试轮次：只有被点的那一路会重新取数 */
  const [attempt, setAttempt] = useState({ parts: 0, notes: 0, designers: 0 });
  const { history, remember, clear } = useSearchHistory();

  const [parts, setParts] = useState<SearchPartState>(() => emptyParts("", ""));
  const [notes, setNotes] = useState<SearchNoteState>(() => emptyNotes(""));
  const [designers, setDesigners] = useState<SearchDesignerState>(() => emptyDesigners(""));
  const [designerWorks, setDesignerWorks] = useState<{ query: string; byId: Record<string, ModPart[]> }>({
    query: "",
    byId: {},
  });
  /* 改件作品的小筛选（概念图「筛选 ⌄」）：只作用于改件结果，不打断其它分组 */
  const [partCategory, setPartCategory] = useState("");

  const seq = useRef({ parts: 0, notes: 0, designers: 0, works: 0 });

  /* 挂载：URL 优先（?q=&tab=），无 URL 时恢复上次会话的滚动位 */
  useEffect(() => {
    const { q, tab: urlTab } = parseSearchUrl(window.location.search);
    if (q) {
      setInput(q);
      setQuery(q);
      setTab(urlTab);
    }
    try {
      if (!savesSearches()) return;
      const raw = window.sessionStorage.getItem(SEARCH_STATE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { scroll?: number };
        if (typeof saved.scroll === "number" && q) {
          requestAnimationFrame(() => window.scrollTo(0, saved.scroll ?? 0));
        }
      }
    } catch {
      /* 本机存储不可用时正常打开 */
    }
  }, []);

  /* 卸载：记住滚动位（返回搜索页可继续浏览） */
  useEffect(() => {
    const save = () => {
      try {
        if (!savesSearches()) return;
        window.sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({ query, tab, scroll: window.scrollY }));
      } catch {
        /* 隐私模式忽略 */
      }
    };
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [query, tab]);

  /* 输入防抖 300ms → 查询词 */
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);

  /* 提交后同步 URL（不新增历史栈：返回键应回上一页，而不是在搜索态里倒退） */
  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (tab !== "all") params.set("tab", tab);
    const next = `/search${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState(null, "", next);
  }, [query, tab]);

  /* ---- 改件：受查询词 + 筛选 + 重试影响（改筛选只重取这一组） ---- */
  useEffect(() => {
    const q = query;
    const category = partCategory;
    const my = ++seq.current.parts;
    if (!q) {
      setParts(emptyParts("", ""));
      return;
    }
    setParts(emptyParts(q, category, true));
    void listModPartsPage({ page: 1, perPage: PARTS_PER_PAGE, keyword: q, category, strict: true })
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
  }, [query, partCategory, attempt.parts]);

  /* ---- 笔记 ---- */
  useEffect(() => {
    const q = query;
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
  }, [query, attempt.notes]);

  /* ---- 设计师 + 代表作（代表作失败只影响缩略图） ---- */
  useEffect(() => {
    const q = query;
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
  }, [query, attempt.designers]);

  const filteredModels = useMemo(() => filterSearchModels(models, query), [models, query]);

  function submit() {
    const next = input.trim();
    if (!next) return;
    setQuery(next);
    remember(next);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function pickHistory(word: string) {
    setInput(word);
    setQuery(word);
    remember(word);
  }

  function clearAll() {
    setInput("");
    setQuery("");
  }

  function loadMoreParts() {
    /* 统一有效性校验：首次加载中、翻页中、条件已变都不允许再发翻页请求 */
    if (!query || parts.loading || parts.loadingMore) return;
    if (parts.query !== query || parts.category !== partCategory) return;
    const q = query;
    const category = partCategory;
    const nextPage = parts.page + 1;
    if (nextPage > parts.totalPages) return;
    const my = ++seq.current.parts;
    setParts((prev) => ({ ...prev, loadingMore: true, error: false }));
    void listModPartsPage({ page: nextPage, perPage: PARTS_PER_PAGE, keyword: q, category, strict: true })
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

  return (
    <>
      <TopBar title="搜索" showBack>
        <button type="button" className="lm-search-page__submit" onClick={submit}>
          搜索
        </button>
      </TopBar>
      <div className="lm-page lm-search-page">
        <form
          className="lm-search-page__form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <SearchInput
            value={input}
            onChange={setInput}
            placeholder="搜索改件、设计师、笔记、模型"
            ariaLabel="搜索"
            autoFocus
          />
        </form>
        <SearchTabs tab={tab} onChange={setTab} />

        {!query ? (
          <div className="lm-search-page__history">
            {history.length ? (
              <>
                <div className="lm-search-page__history-head">
                  <h2 className="lm-search-page__section-title">搜索历史</h2>
                  <button type="button" className="lm-search-page__clear" onClick={clear}>
                    清空
                  </button>
                </div>
                <div className="lm-search-page__history-list">
                  {history.map((word) => (
                    <button key={word} type="button" className="lm-search-page__history-chip" onClick={() => pickHistory(word)}>
                      {word}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="lm-meta">搜索改件、设计师、笔记与模型</p>
            )}
          </div>
        ) : (
          /* 点任一结果 = 完成一次搜索：离开前把当前词写进本机历史（提交按钮之外的第二条入口） */
          <div onClickCapture={() => remember(query)}>
            <SearchResults
              tab={tab}
              query={query}
              models={filteredModels}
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
