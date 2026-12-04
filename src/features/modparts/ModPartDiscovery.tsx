"use client";

/**
 * 指南 03「改件发现」列表（/mod-parts 恢复独立页）
 *
 * - 搜索 + 三档作品类型（全部作品 / 3D 体验 / 图文展示）互斥，可叠加品类
 * - 3D 体验用 `canPreviewModPart` 同一判据（列表说有、点进去没有 = 不合格）；
 *   图文展示 = 没有模型文件（加工中的件不进图文，避免误标可下载）
 * - 服务端分页（listModPartsPage，B3 口径）：筛选/关键词/类型全下推 PB，本组件只持已加载页
 * - 返回保持：类型/品类/关键词/已加载页/滚动位进 sessionStorage，详情页返回可继续浏览
 * - 列表不请求 GLB：卡片只吃效果图（模型文件只在详情页/体验浮层按需加载）
 * - 指南 03 的「设计师」入口属于指南 04 的独立索引页；本页先不做假入口
 */
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/States";
import ModPartCard from "@/features/modparts/ModPartCard";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { listModPartsPage } from "@/lib/api";
import { buildConfig, featureFlags } from "@/lib/config";
import type { ModPart } from "@/lib/types";

const STORE_KEY = "lemo.modparts.discovery.v1";
const PER_PAGE = 24;

type Kind = "all" | "model" | "photo";
const KIND_ITEMS: { key: Kind; label: string }[] = [
  { key: "all", label: "全部作品" },
  { key: "model", label: "3D 体验" },
  { key: "photo", label: "图文展示" },
];
const CATEGORY_ITEMS = [
  { key: "", label: "全部" },
  ...buildConfig.categories.filter((c) => c !== "全部").map((c) => ({ key: c, label: c })),
];

interface Snapshot {
  kind: Kind;
  category: string;
  keyword: string;
  items: ModPart[];
  total: number;
  page: number;
  scroll: number;
}

/** 快照是不可信输入（手改/旧版残留）：类型与品类不在值域内就当没有 */
function readSnapshot(): Snapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw) as Snapshot;
    if (!snap || !KIND_ITEMS.some((k) => k.key === snap.kind)) return null;
    if (typeof snap.keyword !== "string" || typeof snap.category !== "string") return null;
    if (!CATEGORY_ITEMS.some((c) => c.key === snap.category)) return null;
    snap.items = (Array.isArray(snap.items) ? snap.items : []).filter(
      (p) => p && typeof p.id === "string" && typeof p.title === "string" && Array.isArray(p.effectPhotos)
    );
    return snap;
  } catch {
    return null;
  }
}

export default function ModPartDiscovery() {
  const [kind, setKind] = useState<Kind>("all");
  const [category, setCategory] = useState("");
  const [keyword, setKeyword] = useState("");
  const [kwDeb, setKwDeb] = useState("");
  const [items, setItems] = useState<ModPart[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /* 重试计数进查询键：失败后重提同一筛选也要真发请求 */
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  const loadingRef = useRef(false);
  const restoredKey = useRef<string | null>(null);
  const scrollRef = useRef(0);
  const navPending = useRef(false);
  const liveRef = useRef({ kind, category, keyword, items, total, page });
  liveRef.current = { kind, category, keyword, items, total, page };

  useEffect(() => {
    const t = setTimeout(() => setKwDeb(keyword.trim()), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  const queryKey = `${kind}|${category}|${kwDeb}|${attempt}`;

  useEffect(() => {
    if (!featureFlags.modPartsIndex) return;
    /* 返回恢复的首帧不重拉（快照就是离开时的服务端结果），同时作废挂载首帧的默认查询 */
    if (restoredKey.current === queryKey) {
      restoredKey.current = null;
      seq.current++;
      return;
    }
    const my = ++seq.current;
    loadingRef.current = true;
    setLoading(true);
    setError("");
    listModPartsPage({ page: 1, perPage: PER_PAGE, keyword: kwDeb, category, kind })
      .then((r) => {
        if (my !== seq.current) return;
        setItems(r.parts);
        setTotal(r.totalItems);
        setPage(r.page);
      })
      .catch(() => {
        if (my !== seq.current) return;
        /* 指南 03：加载失败保留旧内容，提供重试——不清列表 */
        setError("改件加载失败，请重试。");
      })
      .finally(() => {
        if (my === seq.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      });
  }, [kind, category, kwDeb, queryKey]);

  const loadMore = () => {
    const my = ++seq.current;
    loadingRef.current = true;
    setLoading(true);
    listModPartsPage({ page: page + 1, perPage: PER_PAGE, keyword: kwDeb, category, kind })
      .then((r) => {
        if (my !== seq.current) return;
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...r.parts.filter((p) => !seen.has(p.id))];
        });
        setTotal(r.totalItems);
        setPage(r.page);
      })
      .catch(() => {
        if (my !== seq.current) return;
        setError("加载更多失败，请重试。");
      })
      .finally(() => {
        if (my === seq.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      });
  };

  /* 滚动位连续记录：路由切换会先把页面滚回顶部再卸载，卸载时读 scrollY 拿到 0 */
  useEffect(() => {
    const onScroll = () => {
      if (navPending.current) return;
      scrollRef.current = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    navPending.current = false;
    const snap = readSnapshot();
    if (snap) {
      setKind(snap.kind);
      setCategory(snap.category);
      setKeyword(snap.keyword);
      setKwDeb(snap.keyword.trim());
      setItems(snap.items);
      setTotal(snap.total);
      setPage(snap.page);
      restoredKey.current = `${snap.kind}|${snap.category}|${snap.keyword.trim()}|0`;
      requestAnimationFrame(() => window.scrollTo(0, snap.scroll));
      setTimeout(() => window.scrollTo(0, snap.scroll), 150);
    }
    const save = () => {
      const cur = liveRef.current;
      const pristine = cur.kind === "all" && !cur.category && !cur.keyword && cur.items.length === 0 && cur.total === 0;
      if (pristine && loadingRef.current) return;
      try {
        window.sessionStorage.setItem(
          STORE_KEY,
          JSON.stringify({
            kind: cur.kind,
            category: cur.category,
            keyword: cur.keyword,
            items: cur.items,
            total: cur.total,
            page: cur.page,
            scroll: scrollRef.current,
          } satisfies Snapshot)
        );
      } catch {
        /* 隐私模式写不进：放弃保持，不挡浏览 */
      }
    };
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
    // 仅挂载/卸载：快照读写不进依赖环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const typeLabel = (part: ModPart) => (canPreviewModPart(part) ? "3D 体验" : "图文展示");
  const hasFilters = kind !== "all" || category !== "" || keyword.trim() !== "";
  const emptyText = hasFilters ? "没有符合条件的改件" : "还没有公开的改件作品";
  const shown = items.map((part) => ({ part, label: typeLabel(part) }));

  if (!featureFlags.modPartsIndex) {
    return <EmptyState text="改件索引暂未开放。" />;
  }

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SearchInput
        value={keyword}
        onChange={setKeyword}
        placeholder="搜索改件、设计师、模型"
        ariaLabel="搜索改件作品"
      />
      <ChipRow
        items={KIND_ITEMS}
        activeKey={kind}
        onChange={(k) => setKind(k as Kind)}
        ariaLabel="作品类型：全部作品 / 3D 体验 / 图文展示"
      />
      <ChipRow
        items={CATEGORY_ITEMS}
        activeKey={category}
        onChange={setCategory}
        ariaLabel="改件品类"
      />

      {error ? (
        <div className="lm-row lm-row--between" role="alert" style={{ gap: 8 }}>
          <span className="lm-meta">{error}</span>
          <Button
            variant="soft"
            onClick={() => {
              setError("");
              setAttempt((a) => a + 1);
            }}
          >
            重试
          </Button>
        </div>
      ) : null}

      {!loading && !items.length && !error ? (
        <EmptyState
          text={emptyText}
          action={
            hasFilters ? (
              <Button
                variant="soft"
                onClick={() => {
                  setKind("all");
                  setCategory("");
                  setKeyword("");
                }}
              >
                清除筛选
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {total > 0 ? (
            <p className="lm-meta" role="status">
              共 {total} 件改件作品
            </p>
          ) : null}
          <div
            className="lm-grid-2col"
            onClickCapture={(e) => {
              if ((e.target as Element).closest("a")) {
                navPending.current = true;
                scrollRef.current = window.scrollY;
              }
            }}
          >
            {shown.map(({ part, label }) => (
              <ModPartCard key={part.id} part={part} typeLabel={label} />
            ))}
          </div>
          {loading ? (
            <p className="lm-meta" style={{ textAlign: "center" }} role="status">
              加载中…
            </p>
          ) : null}
          {!loading && items.length < total ? (
            <Button variant="soft" block onClick={loadMore}>
              加载更多（{items.length}/{total}）
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
