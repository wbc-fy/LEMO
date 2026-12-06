"use client";

/**
 * 指南 04「设计师索引」容器：搜索（防抖 300ms）+ 排序胶囊（推荐 / 最新 / 作品数）
 * + 列表与分页。只统计公开作品（数据口径在 listDesignersPage，与详情页同权限）。
 *
 * V3.1.6（复审）：服务端聚合分页 + 异步竞态收口——
 * - 每次查询带代次与「条件快照」，响应回来先比对再落地；
 * - **渲染层再校验归属**：列表属于哪组 keyword/sort 由 `ownedBy` 记录，条件不符就当作
 *   "还没到"（骨架屏），旧结果不会闪回；
 * - 翻页入口校验 loading / loadingMore / 页码上限 / 所属条件；
 * - 旧翻页响应的 success / catch / finally 都不会影响新查询（代次 + 条件双判）；
 * - 首屏错误与翻页错误分开：翻页失败只保留**一个**重试入口（同一个 loadMore，读同一页），
 *   失败不推进页码。
 */
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import DesignerEntryCard from "@/features/designers/DesignerEntryCard";
import { DESIGNER_SORTS, listDesignersPage } from "@/lib/api";
import type { DesignerEntry, DesignerSort } from "@/lib/api";

const PER_PAGE = 20;

export default function DesignerIndex() {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<DesignerSort>("recommend");
  const [items, setItems] = useState<DesignerEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  /** "first" = 首屏/换条件失败；"more" = 翻页失败（保留已有结果，重试同一页） */
  const [errorKind, setErrorKind] = useState<"" | "first" | "more">("");
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  /** 当前列表属于哪组条件；渲染与翻页都以它为准 */
  const ownedBy = useRef<{ keyword: string; sort: DesignerSort }>({ keyword: "", sort: "recommend" });
  const active = useRef({ keyword: "", sort: "recommend" as DesignerSort });
  active.current = { keyword, sort };

  const owned = ownedBy.current.keyword === keyword && ownedBy.current.sort === sort;
  /* 归属不明（刚换条件、结果还没到）一律按"加载中"处理：
     不显示上一轮的列表、错误或空态，避免闪现旧状态 */
  const pending = !owned || (loading && !owned);
  const visible = owned ? items : [];
  const ownedPage = owned ? page : 0;
  const ownedTotalPages = owned ? totalPages : 0;
  const ownedTotal = owned ? total : 0;

  /* 输入防抖 300ms → 查询词 */
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);

  /* 查询词/排序/重试：首屏与换条件都重拉第一页，seq 只接最后一次 */
  useEffect(() => {
    const my = ++seq.current;
    const kw = keyword;
    const order = sort;
    setLoading(true);
    setLoadingMore(false);
    setErrorKind("");
    setItems([]); // 立即清场：旧条件下的结果不在新条件下残留
    setTotal(0);
    setPage(0);
    setTotalPages(0);
    listDesignersPage({ page: 1, perPage: PER_PAGE, keyword: kw, sort: order, strict: true })
      .then((res) => {
        if (my !== seq.current) return;
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        ownedBy.current = { keyword: kw, sort: order };
        setItems(res.designers);
        setTotal(res.totalItems);
        setPage(res.page);
        setTotalPages(res.totalPages);
      })
      .catch(() => {
        if (my !== seq.current) return;
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        /* 失败也要认领这组条件：否则渲染层会一直按"加载中"处理，错误永远不显示 */
        ownedBy.current = { keyword: kw, sort: order };
        setErrorKind("first");
      })
      .finally(() => {
        if (my === seq.current) setLoading(false);
      });
  }, [keyword, sort, attempt]);

  function loadMore() {
    if (loading || loadingMore) return;
    const kw = ownedBy.current.keyword;
    const order = ownedBy.current.sort;
    /* 归属校验：列表不属于当前条件时不允许翻页 */
    if (kw !== active.current.keyword || order !== active.current.sort) return;
    if (page >= totalPages) return;
    const my = ++seq.current;
    setLoadingMore(true);
    setErrorKind("");
    listDesignersPage({ page: page + 1, perPage: PER_PAGE, keyword: kw, sort: order, strict: true })
      .then((res) => {
        if (my !== seq.current) return;
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        setItems((prev) => {
          const seen = new Set(prev.map((d) => d.id));
          return [...prev, ...res.designers.filter((d) => !seen.has(d.id))];
        });
        setTotal(res.totalItems);
        setPage(res.page);
        setTotalPages(res.totalPages);
      })
      .catch(() => {
        /* 失败不推进页码：保留已有结果，重试仍读同一页 */
        if (my !== seq.current) return;
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        setErrorKind("more");
      })
      .finally(() => {
        if (my === seq.current) setLoadingMore(false);
      });
  }

  const canLoadMore = !loading && !loadingMore && errorKind !== "more" && ownedPage > 0 && ownedPage < ownedTotalPages;

  return (
    <div className="lm-designers">
      <SearchInput value={input} onChange={setInput} placeholder="搜索设计师、工作室" ariaLabel="搜索设计师" />
      <div className="lm-designers__sorts" role="group" aria-label="设计师排序">
        {DESIGNER_SORTS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={sort === item.key}
            className={sort === item.key ? "lm-designers__sort lm-designers__sort--active" : "lm-designers__sort"}
            onClick={() => setSort(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 翻页失败只留这一个重试入口（读同一页）；首屏失败走 attempt 重拉第一页 */}
      {owned && errorKind === "more" && visible.length ? (
        <div className="lm-designers__error" role="alert">
          <span className="lm-meta">加载失败，请重试。</span>
          <Button variant="soft" onClick={loadMore}>
            重试
          </Button>
        </div>
      ) : null}

      {owned && errorKind === "first" ? (
        <div className="lm-designers__error" role="alert">
          <span className="lm-meta">设计师加载失败，请重试。</span>
          <Button variant="soft" onClick={() => setAttempt((n) => n + 1)}>
            重试
          </Button>
        </div>
      ) : null}

      {(pending || (loading && !visible.length)) && !visible.length ? <SkeletonRows count={4} /> : null}

      {owned && !loading && errorKind !== "first" && !visible.length ? (
        <EmptyState text={keyword ? "没有匹配的设计师" : "还没有发布作品的设计师"} />
      ) : null}

      {visible.length ? (
        <>
          <div className="lm-designers__list">
            {visible.map((designer) => (
              <DesignerEntryCard key={designer.id} designer={designer} />
            ))}
          </div>
          {loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
          {canLoadMore ? (
            <Button variant="soft" block onClick={loadMore}>
              加载更多（{visible.length}/{ownedTotal}）
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
