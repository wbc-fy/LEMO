"use client";

/**
 * 指南 04「设计师索引」容器：搜索（防抖 300ms）+ 排序胶囊（推荐 / 最新 / 作品数）
 * + 列表与分页。只统计公开作品（数据口径在 listDesignersPage，与详情页同权限）。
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
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  /* 输入防抖 300ms → 查询词 */
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);

  /* 查询词/排序/重试：首屏与换条件都重拉第一页，seq 只接最后一次 */
  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    setError(false);
    /* V3.1.1：换条件必须同时收掉"加载更多"态。旧请求的 finally 因 seq 已变而跳过，
       若不在这里复位，loadingMore 会永久为 true → 按钮被隐藏、列表再也翻不动。 */
    setLoadingMore(false);
    listDesignersPage({ page: 1, perPage: PER_PAGE, keyword, sort })
      .then((res) => {
        if (my !== seq.current) return;
        setItems(res.designers);
        setTotal(res.totalItems);
        setPage(res.page);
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
    const my = ++seq.current;
    setLoadingMore(true);
    listDesignersPage({ page: page + 1, perPage: PER_PAGE, keyword, sort })
      .then((res) => {
        if (my !== seq.current) return;
        setItems((prev) => {
          const seen = new Set(prev.map((d) => d.id));
          return [...prev, ...res.designers.filter((d) => !seen.has(d.id))];
        });
        setTotal(res.totalItems);
        setPage(res.page);
      })
      .catch(() => {
        if (my !== seq.current) return;
        setError(true);
      })
      .finally(() => {
        if (my === seq.current) setLoadingMore(false);
      });
  }

  return (
    <div className="lm-designers">
      <SearchInput
        value={input}
        onChange={setInput}
        placeholder="搜索设计师、工作室"
        ariaLabel="搜索设计师"
      />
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
          <span className="lm-meta">设计师加载失败，请重试。</span>
          <Button variant="soft" onClick={() => setAttempt((n) => n + 1)}>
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
          {loadingMore ? (
            <p className="lm-designers__loading" role="status">
              加载中…
            </p>
          ) : null}
          {!loadingMore && items.length < total ? (
            <Button variant="soft" block onClick={loadMore}>
              加载更多（{items.length}/{total}）
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
