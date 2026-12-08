"use client";

/**
 * 指南 03 改件发现的数据与返回保持（与渲染分离，便于单测/复用）。
 *
 * 口径：
 * - 筛选（类型/品类/关键词）与排序全下推 PB，服务端分页；本 hook 只持已加载页
 * - seq 防竞态：快切筛选/排序时旧响应不回写；失败保留旧内容，重试计数进查询键
 * - 返回保持：类型/品类/关键词/排序/已加载页/滚动位进 sessionStorage，
 *   回到列表首帧不重拉（快照就是离开时的服务端结果）
 * - 快照升级 v1→v2：新增 `sort`；读时先 v2、再回落 v1（旧快照的排序按默认值解释），
 *   写时只写 v2 并清掉 v1，避免两代键长期并存
 */
import { useEffect, useRef, useState } from "react";
import {
  isModPartSort,
  listModPartDesigners,
  listModPartsPage,
  resolveModPartSort,
  type ModPartDesigner,
  type ModPartSort,
} from "@/lib/api";
import { buildConfig, featureFlags } from "@/lib/config";
import type { ModPart } from "@/lib/types";

const STORE_KEY = "lemo.modparts.discovery.v2";
/** 旧版快照键：只读兼容，写新快照时顺手删掉 */
const LEGACY_STORE_KEY = "lemo.modparts.discovery.v1";
const PER_PAGE = 24;

/** 发现页默认排序 = 综合（其他消费方默认仍是最新；见 DEFAULT_MODPART_SORT） */
export const DISCOVERY_DEFAULT_SORT: ModPartSort = "comprehensive";

export type DiscoveryKind = "all" | "model" | "photo" | "designers";
export const DISCOVERY_KINDS: { key: DiscoveryKind; label: string }[] = [
  { key: "all", label: "全部作品" },
  { key: "model", label: "3D 体验" },
  { key: "photo", label: "图文展示" },
  { key: "designers", label: "设计师" },
];
export const DISCOVERY_CATEGORIES = [
  { key: "", label: "全部" },
  ...buildConfig.categories.filter((c) => c !== "全部").map((c) => ({ key: c, label: c })),
];

export interface DiscoverySnapshot {
  kind: DiscoveryKind;
  category: string;
  keyword: string;
  /** Batch 02A：排序（旧快照缺该键时按发现页默认排序解释） */
  sort: ModPartSort;
  items: ModPart[];
  total: number;
  page: number;
  scroll: number;
}

/**
 * 快照解析（纯函数，单测见 tests/lib/modparts-discovery.test.ts）。
 * 快照是不可信输入（手改/旧版残留）：类型与品类不在值域内就当没有；
 * 排序是展示偏好且可安全回落——缺键/坏值只归一到默认，不因此丢掉整份返回态
 * （丢整份的代价是滚动位与已加载页一起没了）。
 * 坏行逐条过滤，不因一条脏数据丢整份返回态。
 */
export function parseDiscoverySnapshot(raw: string | null): DiscoverySnapshot | null {
  if (!raw) return null;
  try {
    const snap = JSON.parse(raw) as DiscoverSnapshotInput;
    if (!snap || !DISCOVERY_KINDS.some((k) => k.key === snap.kind)) return null;
    if (typeof snap.keyword !== "string" || typeof snap.category !== "string") return null;
    if (!DISCOVERY_CATEGORIES.some((c) => c.key === snap.category)) return null;
    if (typeof snap.total !== "number" || typeof snap.page !== "number" || typeof snap.scroll !== "number") return null;
    snap.sort = isModPartSort(snap.sort) ? snap.sort : DISCOVERY_DEFAULT_SORT;
    snap.items = (Array.isArray(snap.items) ? snap.items : []).filter(
      (p) => p && typeof p.id === "string" && typeof p.title === "string" && Array.isArray(p.effectPhotos)
    );
    return snap as DiscoverySnapshot;
  } catch {
    return null;
  }
}

/** 快照的原始输入形状：sort 可能缺省（v1）也可能是任意脏值 */
type DiscoverSnapshotInput = Omit<DiscoverySnapshot, "sort"> & { sort?: unknown };

function readSnapshot(): DiscoverySnapshot | null {
  if (typeof window === "undefined") return null;
  const fresh = parseDiscoverySnapshot(window.sessionStorage.getItem(STORE_KEY));
  if (fresh) return fresh;
  /* 旧版快照（v1）兼容：没有 sort 字段，解析时归一到默认排序 */
  return parseDiscoverySnapshot(window.sessionStorage.getItem(LEGACY_STORE_KEY));
}

export function useModPartDiscovery() {
  const [kind, setKind] = useState<DiscoveryKind>("all");
  const [category, setCategory] = useState("");
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<ModPartSort>(DISCOVERY_DEFAULT_SORT);
  const [kwDeb, setKwDeb] = useState("");
  const [items, setItems] = useState<ModPart[]>([]);
  const [designers, setDesigners] = useState<ModPartDesigner[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /* 重试计数进查询键：失败后重提同一筛选也要真发请求 */
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  const loadingRef = useRef(false);
  const designersKey = useRef("");
  const restoredKey = useRef<string | null>(null);
  const scrollRef = useRef(0);
  const navPending = useRef(false);
  const liveRef = useRef({ kind, category, keyword, sort, items, total, page });
  liveRef.current = { kind, category, keyword, sort, items, total, page };

  useEffect(() => {
    const t = setTimeout(() => setKwDeb(keyword.trim()), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  const queryKey = `${kind}|${category}|${kwDeb}|${resolveModPartSort(sort)}|${attempt}`;

  useEffect(() => {
    if (!featureFlags.modPartsIndex) return;
    /* 设计师 tab：与作品筛选正交，只在切入该 tab / 重试时拉一次索引 */
    if (kind === "designers") {
      const key = `designers|${attempt}`;
      if (designersKey.current === key) return;
      designersKey.current = key;
      const my = ++seq.current;
      loadingRef.current = true;
      setLoading(true);
      setError("");
      listModPartDesigners()
        .then((list) => {
          if (my !== seq.current) return;
          setDesigners(list);
        })
        .catch(() => {
          if (my !== seq.current) return;
          setError("设计师加载失败，请重试。");
        })
        .finally(() => {
          if (my === seq.current) {
            loadingRef.current = false;
            setLoading(false);
          }
        });
      return;
    }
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
    listModPartsPage({ page: 1, perPage: PER_PAGE, keyword: kwDeb, category, kind, sort })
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
  }, [kind, category, kwDeb, sort, queryKey]);

  function loadMore() {
    if (kind === "designers") return;
    const my = ++seq.current;
    loadingRef.current = true;
    setLoading(true);
    listModPartsPage({ page: page + 1, perPage: PER_PAGE, keyword: kwDeb, category, kind, sort })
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
  }

  function retry() {
    setError("");
    setAttempt((a) => a + 1);
  }

  function clearFilters() {
    setKind("all");
    setCategory("");
    setKeyword("");
  }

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
      setSort(snap.sort);
      setKwDeb(snap.keyword.trim());
      setItems(snap.items);
      setTotal(snap.total);
      setPage(snap.page);
      restoredKey.current = `${snap.kind}|${snap.category}|${snap.keyword.trim()}|${snap.sort}|0`;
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
            sort: cur.sort,
            items: cur.items,
            total: cur.total,
            page: cur.page,
            scroll: scrollRef.current,
          } satisfies DiscoverySnapshot)
        );
        /* v2 已写入：清掉 v1，避免两代快照长期并存（读取顺序 v2 → v1，兜底仍在） */
        window.sessionStorage.removeItem(LEGACY_STORE_KEY);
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

  return {
    kind,
    setKind,
    category,
    setCategory,
    keyword,
    setKeyword,
    sort,
    setSort,
    items,
    designers,
    total,
    loading,
    error,
    hasMore: kind !== "designers" && items.length < total,
    loadMore,
    retry,
    clearFilters,
    /** 点卡片导航前冻结滚动位（游客返回保持用） */
    freezeScroll() {
      navPending.current = true;
      scrollRef.current = window.scrollY;
    },
  };
}
