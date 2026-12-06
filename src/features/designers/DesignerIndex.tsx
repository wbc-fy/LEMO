"use client";

/**
 * 指南 04「设计师索引」容器：搜索（防抖 300ms）+ 排序胶囊（推荐 / 最新 / 作品数）
 * + 列表与分页。只统计公开作品（数据口径在 listDesignersPage，与详情页同权限）。
 *
 * V3.1.6：服务端聚合分页 + 异步竞态收口——
 * - 每次查询带自己的代次与「查询条件快照」，响应回来先比对再落地；
 * - 换词 / 换排序时立即清空列表并复位"加载更多"，旧响应一律丢弃；
 * - 翻页用响应里的 page 推进，失败不推进页码、保留已有结果并给重试；
 * - 首屏加载与翻页加载分开（loading / loadingMore），空态与错误态互斥。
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
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  /* 当前生效的查询条件：翻页/失败分支都要比对它，避免旧条件写回 */
  const active = useRef({ keyword: "", sort: "recommend" as DesignerSort });
  active.current = { keyword, sort };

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
    setLoadingMore(false); // 换条件必须收掉"加载更多"态（旧 finally 会被 seq 跳过）
    setError(false);
    setItems([]); // 立即清场：旧条件下的结果不得在新条件下方残留
    setTotal(0);
    setPage(0);
    setTotalPages(0);
    listDesignersPage({ page: 1, perPage: PER_PAGE, keyword: kw, sort: order, strict: true })
      .then((res) => {
        if (my !== seq.current) return;
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        setItems(res.designers);
        setTotal(res.totalItems);
        setPage(res.page);
        setTotalPages(res.totalPages);
      })
      .catch(() => {
        if (my !== seq.current) return;
        setError(true);
      })
      .finally(() => {
        if (my === seq.current) setLoading(false);
      });
  }, [keyword, sort, attempt]);

  function loadMore() {
    if (loading || loadingMore) return;
    const kw = active.current.keyword;
    const order = active.current.sort;
    if (page >= totalPages) return;
    const my = ++seq.current;
    setLoadingMore(true);
    setError(false);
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
        if (my !== seq.current) return;
        /* 失败不推进页码：保留已有结果，重试仍读同一页 */
        if (active.current.keyword !== kw || active.current.sort !== order) return;
        setError(true);
      })
      .finally(() => {
        if (my === seq.current) setLoadingMore(false);
      });
  }

  const canLoadMore = !loading && !loadingMore && !error && page > 0 && page < totalPages;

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

      {error ? (
        <div className="lm-designers__error" role="alert">
          <span className="lm-meta">{items.length ? "加载失败，请重试。" : "设计师加载失败，请重试。"}</span>
          <Button
            variant="soft"
            onClick={() => {
              if (items.length && canLoadMore === false && page > 0 && page < totalPages) {
                /* 翻页失败：重试同一页；否则重跑第一页 */
                loadMore();
                return;
              }
              setAttempt((n) => n + 1);
            }}
          >
            重试
          </Button>
        </div>
      ) : null}

      {loading && !items.length ? <SkeletonRows count={4} /> : null}

      {!loading && !error && !items.length ? (
        <EmptyState text={keyword ? "没有匹配的设计师" : "还没有发布作品的设计师"} />
      ) : null}

      {items.length ? (
        <>
          <div className="lm-designers__list">
            {items.map((designer) => (
              <DesignerEntryCard key={designer.id} designer={designer} />
            ))}
          </div>
          {loadingMore ? <p className="lm-meta">正在加载更多…</p> : null}
          {!loadingMore && page < totalPages ? (
            <Button variant="soft" block onClick={loadMore}>
              加载更多（{items.length}/{total}）
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
