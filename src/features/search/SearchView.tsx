"use client";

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
 * V3.1.5 搜索可靠性（P2 第四批）：
 * - **每次查询都有独立序号**：换词 / 改筛选 / 点重试都会让旧响应作废；
 * - **清空搜索词也作废所有在途请求**（旧实现直接 return，旧响应回来照样写回结果）；
 * - 请求结果回来时再比对「当前词 + 当前筛选」，防止跨查询串味；
 * - 首屏加载与「加载更多」拆成两个状态（loading / loadingMore），
 *   空结果只在「不是加载中、没有错误」时成立；
 * - 设计师代表作用 try/catch 独立兜底，Promise.all 的失败不再变成未处理拒绝；
 * - 失败保留重试入口（error 态与 loading、empty 互斥）。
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
import { listModPartDesigners, listModPartsPage, searchPostsPaged, type ModPartDesigner } from "@/lib/api";
import type { BuildModelSummary, ModPart, Post } from "@/lib/types";

const PARTS_PER_PAGE = 24;
const NOTES_PER_PAGE = 10;

const emptyParts = (loading = false): SearchPartState => ({
  items: [],
  total: 0,
  loading,
  loadingMore: false,
  error: false,
});
const emptyNotes = (loading = false): SearchNoteState => ({
  items: [],
  total: 0,
  loading,
  loadingMore: false,
  error: false,
});
const emptyDesigners = (loading = false): SearchDesignerState => ({ items: [], loading, error: false });

export default function SearchView({ models }: { models: BuildModelSummary[] }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<SearchTab>("all");
  const [attempt, setAttempt] = useState(0);
  const { history, remember, clear } = useSearchHistory();

  const [parts, setParts] = useState<SearchPartState>(() => emptyParts());
  const [notes, setNotes] = useState<SearchNoteState>(() => emptyNotes());
  const [designers, setDesigners] = useState<SearchDesignerState>(() => emptyDesigners());
  const [designerWorks, setDesignerWorks] = useState<Record<string, ModPart[]>>({});
  /* 改件作品的小筛选（概念图「筛选 ⌄」）：只作用于改件结果，不打断其它分组 */
  const [partCategory, setPartCategory] = useState("");

  /* 每类请求各自的序号 + 一份"当前有效请求条件"快照 */
  const seq = useRef({ parts: 0, notes: 0, designers: 0, works: 0 });
  const active = useRef({ query: "", category: "", attempt: 0 });
  active.current = { query, category: partCategory, attempt };
  const isCurrent = (kind: keyof typeof seq.current) => seq.current[kind];

  /* 挂载：URL 优先（?q=&tab=），无 URL 时恢复上次会话的滚动位 */
  useEffect(() => {
    const { q, tab: urlTab } = parseSearchUrl(window.location.search);
    if (q) {
      setInput(q);
      setQuery(q);
      setTab(urlTab);
    }
    try {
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
        window.sessionStorage.setItem(
          SEARCH_STATE_KEY,
          JSON.stringify({ query, tab, scroll: window.scrollY })
        );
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

  /* 查询词/筛选/重试：三类结果各自请求，序号只接最后一次 */
  useEffect(() => {
    const q = query;
    const category = partCategory;
    const ticket = attempt;

    if (!q) {
      /* 清空搜索词：**必须作废在途请求**，否则旧响应回来会把结果重新写进空搜索页 */
      seq.current.parts += 1;
      seq.current.notes += 1;
      seq.current.designers += 1;
      seq.current.works += 1;
      setParts(emptyParts());
      setNotes(emptyNotes());
      setDesigners(emptyDesigners());
      setDesignerWorks({});
      return;
    }

    const partsSeq = ++seq.current.parts;
    const notesSeq = ++seq.current.notes;
    const designersSeq = ++seq.current.designers;
    seq.current.works += 1; // 新的设计师查询：旧的代表作也一并作废
    const stillCurrent = (kind: "parts" | "notes" | "designers", my: number) =>
      my === isCurrent(kind) &&
      active.current.query === q &&
      active.current.category === category &&
      active.current.attempt === ticket;

    setParts(emptyParts(true));
    setNotes(emptyNotes(true));
    setDesigners(emptyDesigners(true));
    setDesignerWorks({});

    void listModPartsPage({ page: 1, perPage: PARTS_PER_PAGE, keyword: q, category })
      .then((res) => {
        if (!stillCurrent("parts", partsSeq)) return;
        setParts({ items: res.parts, total: res.totalItems, loading: false, loadingMore: false, error: false });
      })
      .catch(() => {
        if (!stillCurrent("parts", partsSeq)) return;
        setParts((prev) => ({ ...prev, loading: false, loadingMore: false, error: true }));
      });

    void searchPostsPaged({ keyword: q, page: 1, perPage: NOTES_PER_PAGE })
      .then((res) => {
        if (!stillCurrent("notes", notesSeq)) return;
        setNotes({ items: res.posts, total: res.totalItems, loading: false, loadingMore: false, error: false });
      })
      .catch(() => {
        if (!stillCurrent("notes", notesSeq)) return;
        setNotes((prev) => ({ ...prev, loading: false, loadingMore: false, error: true }));
      });

    void listModPartDesigners()
      .then((all) => {
        if (!stillCurrent("designers", designersSeq)) return null;
        const hit = filterSearchDesigners(all, q);
        setDesigners({ items: hit, loading: false, error: false });
        return hit;
      })
      .then(async (hit) => {
        if (!hit || !hit.length) return;
        /* 代表作：独立序号 + 独立 try/catch —— 它的失败是"少一组缩略图"，
           不该把设计师结果整体打成错误，也不能变成未处理的 Promise 拒绝。 */
        const worksSeq = ++seq.current.works;
        const top = hit.slice(0, 3);
        try {
          const pairs = await Promise.all(
            top.map((designer) =>
              listModPartsPage({ page: 1, perPage: 4, authorId: designer.id }).then(
                (res) => [designer.id, res.parts] as const
              )
            )
          );
          if (worksSeq !== seq.current.works) return;
          if (!stillCurrent("designers", designersSeq)) return;
          setDesignerWorks(Object.fromEntries(pairs));
        } catch {
          if (worksSeq !== seq.current.works) return;
          setDesignerWorks({});
        }
      })
      .catch(() => {
        if (!stillCurrent("designers", designersSeq)) return;
        setDesigners({ items: [], loading: false, error: true });
      });
  }, [query, attempt, partCategory]);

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
    if (!query) return;
    const q = query;
    const category = partCategory;
    const my = ++seq.current.parts;
    setParts((prev) => ({ ...prev, loadingMore: true, error: false }));
    void listModPartsPage({ page: Math.ceil(parts.items.length / PARTS_PER_PAGE) + 1, perPage: PARTS_PER_PAGE, keyword: q, category })
      .then((res) => {
        /* 翻页响应同样要比对条件：期间换词/换筛选的话，这一页已经不属于当前结果 */
        if (my !== seq.current.parts) return;
        if (active.current.query !== q || active.current.category !== category) return;
        setParts((prev) => {
          const seen = new Set(prev.items.map((p) => p.id));
          return {
            items: [...prev.items, ...res.parts.filter((p) => !seen.has(p.id))],
            total: res.totalItems,
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
      })
      .catch(() => {
        if (my !== seq.current.parts) return;
        setParts((prev) => ({ ...prev, loadingMore: false, error: true }));
      });
  }

  function loadMoreNotes() {
    if (!query) return;
    const q = query;
    const my = ++seq.current.notes;
    setNotes((prev) => ({ ...prev, loadingMore: true, error: false }));
    void searchPostsPaged({ keyword: q, page: Math.ceil(notes.items.length / NOTES_PER_PAGE) + 1, perPage: NOTES_PER_PAGE })
      .then((res) => {
        if (my !== seq.current.notes) return;
        if (active.current.query !== q) return;
        setNotes((prev) => {
          const seen = new Set(prev.items.map((p) => p.id));
          return {
            items: [...prev.items, ...res.posts.filter((p) => !seen.has(p.id))],
            total: res.totalItems,
            loading: false,
            loadingMore: false,
            error: false,
          };
        });
      })
      .catch(() => {
        if (my !== seq.current.notes) return;
        setNotes((prev) => ({ ...prev, loadingMore: false, error: true }));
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
              designerWorks={designerWorks}
              partCategory={partCategory}
              onPartCategory={setPartCategory}
              onSeeMore={setTab}
              onLoadMoreParts={loadMoreParts}
              onLoadMoreNotes={loadMoreNotes}
              onRetry={() => setAttempt((n) => n + 1)}
              onClear={clearAll}
            />
          </div>
        )}
      </div>
    </>
  );
}
