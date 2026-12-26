"use client";

import { restoreListScroll } from "@/lib/restoreListScroll";

import { externalOnly, sourceLabels, type PartSource } from "./partSource";
import { savesSearches } from "@/lib/searchPrivacy";

/**
 * 指南 03 改件发现的数据与返回保持（与渲染分离，便于单测/复用）。
 *
 * 口径：
 * - 筛选/排序/重试全部是**服务端查询**：查询条件拼成 queryKey，结果按归属校验后落地
 * - `ownedBy`（对齐 DesignerIndex 的机制）：当前 items/page/totalPages 属于哪一组条件；
 *   条件不符时不把它们当"当前结果"用（骨架），也不允许翻页、不允许写快照。
 *   这样排序/类型/品类/关键词/重试随便快切，旧请求都不可能和新条件混在一起。
 * - seq 竞态保护 + 归属双判：响应回来先比代次，再比条件，二者都对才落地。
 * - 分页终止条件用**服务端 totalPages**（不是"去重后的条数 < total"，那样在服务端
 *   有重叠/并发变化时会永远为真，导致重复翻页）。
 * - 请求走 strict：真实失败要报错 + 重试入口，不能伪装成"还没有作品"。
 * - 返回保持：快照 v3 存 kind/categories/keyword/sort/totalPages/已加载页/滚动位。
 *   兼容链：v1（Batch 01，实际是 latest 序，单品类）→ v2（Batch 02A，含 sort，单品类）
 *   → v3（Batch 02B，多品类数组）。旧的单品类字段一律迁移成数组，不小看它——
 *   品类是查询条件，迁移错就等于拿别的一组结果继续翻页。
 *   v2 的 sort 非法 → 整份作废；v3 的 categories 非数组或含"未知/失效品类"→ 整份作废
 *   （丢弃脏值后继续翻页会拿别的一组结果当当前结果）。
 * - 写快照只从 `lastOwned`（最后一次归属明确的结果）取，禁止把旧列表配新条件写进去。
 * - Batch 02C：首屏排序优先级 = 合法快照 > 合法本地偏好（仅 localStorage）> 默认综合；
 *   偏好只在"主动点排序"时写入，恢复路径不写；读偏好不额外发首屏查询（跳过首帧机制同上）。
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
import { buildConfig, featureFlags, MODPART_CATEGORY_KEYS, normalizeModPartCategories } from "@/lib/config";
import { readModPartSortPreference, resolveInitialSort, writeModPartSortPreference } from "@/features/modparts/modPartSortPreference";
import type { ModPart } from "@/lib/types";

const STORE_KEY = "lemo.modparts.discovery.v3";
/** 旧版快照键（v2 = Batch 02A，v1 = Batch 01）：只读兼容，写新快照时顺手删掉 */
const LEGACY_STORE_KEY_V2 = "lemo.modparts.discovery.v2";
const LEGACY_STORE_KEY_V1 = "lemo.modparts.discovery.v1";
const PER_PAGE = 24;

/** 发现页默认排序 = 综合（其他消费方默认仍是最新；见 DEFAULT_MODPART_SORT）。
 *  注意：这只影响**新访问且没有本地排序偏好**的情况（Batch 02C）；v1 旧快照要迁移成 latest，
 *  见 readSnapshot 与 resolveInitialSort。 */
export const DISCOVERY_DEFAULT_SORT: ModPartSort = "comprehensive";
/** v1 快照（Batch 01）真实使用的排序 */
export const LEGACY_SNAPSHOT_SORT: ModPartSort = "latest";
/** 列表投影版本：02C 起卡片投影含 processedKey。
 *  旧快照（无此标记）里 ticket 路径 + pieces=0 的行无法区分"加工中"与"已加工完成"，
 *  恢复时必须按条件重拉而不是复用列表（见 hasUnknownPreviewState）。 */
export const SNAPSHOT_PROJECTION = 2;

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
/** 可多选的品类键（不含「全部」，顺序沿用配置：抽屉/胶囊都按这个顺序铺） */
export const DISCOVERY_CATEGORY_KEYS = DISCOVERY_CATEGORIES.filter((c) => c.key).map((c) => c.key);

/** 已加载列表的查询条件（翻页/快照都以它为准，而不是当前输入框）。
 *  kind 用作品三档：设计师 tab 走的是另一条索引请求，不属于作品分页。 */
type PartsKind = "all" | "model" | "photo";
interface QueryParams {
  kind: PartsKind;
  source: PartSource;
  /** 多品类（已规范化：白名单 + 去重 + 码点排序）；空数组 = 全部品类 */
  categories: string[];
  /** 实际下推的（防抖后的）关键词 */
  keyword: string;
  sort: ModPartSort;
}

interface OwnedList {
  params: QueryParams;
  items: ModPart[];
  total: number;
  page: number;
  totalPages: number;
}

export interface DiscoverySnapshot {
  kind: DiscoveryKind;
  source?: PartSource;
  /** v3：多品类（规范化后）；v1/v2 的 `category` 单值在解析时迁移成数组 */
  categories: string[];
  keyword: string;
  sort: ModPartSort;
  /** 写入该快照时的列表投影版本（缺省 0 = 02C 之前的旧投影，没有 processedKey） */
  projection: number;
  items: ModPart[];
  total: number;
  page: number;
  totalPages: number;
  marketPage?: number;
  scroll: number;
}

function snapshotKey(
  params: { kind: DiscoveryKind; source?: PartSource; categories: string[]; keyword: string; sort: ModPartSort },
  attempt = 0
): string {
  /* 品类数组先规范化再拼键：点选顺序不同、重复点选都必须落到同一个归属键 */
  return `${params.kind}|${params.source ?? "all"}|${normalizeModPartCategories(params.categories).join(",")}|${params.keyword}|${resolveModPartSort(params.sort)}|${attempt}`;
}

/** 旧快照缺少 totalPages 时按每页条数推算：只会偏小（安全下界），真实值由下一页响应校正 */
function deriveTotalPages(total: number, page: number): number {
  return Math.max(1, page, Math.ceil(total / PER_PAGE));
}

/**
 * 快照解析（纯函数，单测见 tests/lib/modparts-discovery.test.ts）。
 * - `version: 1`（Batch 01）：永远是 latest 序；单品类 `category` 迁移为 `categories`；
 * - `version: 2`（Batch 02A）：sort 必须合法，否则整份作废；单品类迁移为 `categories`；
 * - 默认 v3：sort 必须合法、`categories` 必须是数组，且**每个元素都是当前合法品类**；
 *   出现未知/失效/非字符串元素 → 整份作废（不复用语义不明的分页缓存）。
 * - 坏行逐条过滤，不因一条脏数据丢整份返回态。
 */
export function parseDiscoverySnapshot(
  raw: string | null,
  opts: { version?: 1 | 2 | 3 } = {}
): DiscoverySnapshot | null {
  const version = opts.version ?? 3;
  if (!raw) return null;
  try {
    const rawSnap = JSON.parse(raw) as Record<string, unknown>;
    if (!rawSnap || !DISCOVERY_KINDS.some((k) => k.key === rawSnap.kind)) return null;
    if (typeof rawSnap.keyword !== "string") return null;
    if (typeof rawSnap.total !== "number" || typeof rawSnap.page !== "number" || typeof rawSnap.scroll !== "number") {
      return null;
    }

    let sort: ModPartSort;
    let categories: string[];
    if (version === 1) {
      /* v1 没有 sort 字段；它当时确实是 latest 序 */
      sort = LEGACY_SNAPSHOT_SORT;
      if (typeof rawSnap.category !== "string") return null;
      if (!DISCOVERY_CATEGORIES.some((c) => c.key === rawSnap.category)) return null;
      categories = rawSnap.category ? [rawSnap.category] : [];
    } else if (version === 2) {
      if (!isModPartSort(rawSnap.sort)) return null;
      sort = rawSnap.sort;
      if (typeof rawSnap.category !== "string") return null;
      if (!DISCOVERY_CATEGORIES.some((c) => c.key === rawSnap.category)) return null;
      categories = rawSnap.category ? [rawSnap.category] : [];
    } else {
      if (!isModPartSort(rawSnap.sort)) return null;
      sort = rawSnap.sort;
      /* v3 必须是数组，且**每个元素都必须是当前合法品类**。
         02B 收尾：旧口径是"未知品类只丢弃"，但这等于用一份语义已经不可判读的缓存
         继续翻第 N 页——例如某品类下线后，丢弃它会让当前条件变成另一个筛选，
         旧分页里的行就和新条件混在一起。这里改为整份作废，由恢复流程按当前条件
         重新拉第 1 页（正常快照——全部是合法品类——行为不变）。 */
      if (!Array.isArray(rawSnap.categories)) return null;
      if (!rawSnap.categories.every((value) => typeof value === "string" && MODPART_CATEGORY_KEYS.includes(value))) {
        return null;
      }
      categories = normalizeModPartCategories(rawSnap.categories);
    }

    const totalPages =
      typeof rawSnap.totalPages === "number"
        ? Math.max(1, rawSnap.totalPages)
        : deriveTotalPages(rawSnap.total, rawSnap.page);

    const items = (Array.isArray(rawSnap.items) ? rawSnap.items : []).filter(
      (p): p is ModPart =>
        Boolean(p) &&
        typeof (p as ModPart).id === "string" &&
        typeof (p as ModPart).title === "string" &&
        Array.isArray((p as ModPart).effectPhotos)
    );

    const source = rawSnap.source ?? "all";
    if (typeof source !== "string" || !Object.hasOwn(sourceLabels, source)) return null;
    if (source !== "all" && rawSnap.kind !== "all" && rawSnap.kind !== "photo") return null;
    if (externalOnly(source as PartSource) && (items.length || rawSnap.total || totalPages > 1)) return null;
    return {
      ...(source !== "all" ? { source: source as PartSource } : {}),
      kind: rawSnap.kind as DiscoveryKind,
      categories,
      keyword: rawSnap.keyword,
      sort,
      projection: typeof rawSnap.projection === "number" ? rawSnap.projection : 0,
      items,
      total: rawSnap.total,
      page: rawSnap.page,
      totalPages,
      ...(Number.isSafeInteger(rawSnap.marketPage) && Number(rawSnap.marketPage) > 1
        ? { marketPage: Number(rawSnap.marketPage) } : {}),
      scroll: rawSnap.scroll,
    };
  } catch {
    return null;
  }
}

/**
 * 旧快照的「预览态是否可判读」（Batch 02C 兼容，2026-12-14）。
 *
 * 02C 之前列表投影没有 `processedKey`：旧快照里的行一旦是 ticket 路径 + pieces=0，
 * 就无法区分"加工中/失败"与"加工完成、只是键还是 ticket"。直接复用这类缓存会让
 * canPreviewModPart 一律判否，**长期错误隐藏「3D 体验」**（直到下次冷加载）。
 * 只有 processedKey === undefined（字段缺席 = 旧投影）才算未知；显式空串或已回写
 * 的值都是可判读的，不能触发失效。
 *
 * 注意：**只对没有投影标记的旧快照调用**（见 SNAPSHOT_PROJECTION）。新投影下
 * processedKey 缺席是"确实还在加工"，属于可判读状态，不能因此清缓存。
 */
export function hasUnknownPreviewState(items: readonly ModPart[]): boolean {
  return items.some(
    (part) =>
      typeof part.glbKey === "string" &&
      part.glbKey.includes("/ticket-") &&
      (part.pieceCount ?? 0) <= 0 &&
      part.processedKey === undefined
  );
}

/** 快照是否因"旧投影 + 预览态不可判读"而不能复用列表/分页（条件仍可恢复） */
export function snapshotHasUnknownPreviewState(snap: {
  projection: number;
  items: readonly ModPart[];
}): boolean {
  return snap.projection < SNAPSHOT_PROJECTION && hasUnknownPreviewState(snap.items);
}

function readSnapshot(kitId: string): DiscoverySnapshot | null {
  if (typeof window === "undefined") return null;
  if (!savesSearches()) return null;
  if (kitId) return parseDiscoverySnapshot(window.sessionStorage.getItem(STORE_KEY + ":" + kitId));
  const fresh = parseDiscoverySnapshot(window.sessionStorage.getItem(STORE_KEY));
  if (fresh) return fresh;
  const v2 = parseDiscoverySnapshot(window.sessionStorage.getItem(LEGACY_STORE_KEY_V2), { version: 2 });
  if (v2) return v2;
  /* v1 兼容：Batch 01 的快照没有 sort 字段，但它当时确实是 latest 序，且品类是单值 */
  return parseDiscoverySnapshot(window.sessionStorage.getItem(LEGACY_STORE_KEY_V1), { version: 1 });
}

export function useModPartDiscovery(kitId = "", fitScope = "") {
  const target = fitScope || kitId;
  const [source, setSource] = useState<PartSource>("all");
  const [kind, setKind] = useState<DiscoveryKind>("all");
  const [categories, setCategoriesState] = useState<string[]>([]);
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<ModPartSort>(DISCOVERY_DEFAULT_SORT);
  const [kwDeb, setKwDeb] = useState("");
  const [items, setItems] = useState<ModPart[]>([]);
  const [designers, setDesigners] = useState<ModPartDesigner[]>([]);
  const [total, setTotal] = useState(0);
  const [marketPage, setMarketPage] = useState(1);
  const marketPageRef = useRef(1);
  marketPageRef.current = marketPage;
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /** "first" = 首屏/换条件失败；"more" = 翻页失败（不推进页码，重试读同一页） */
  const [errorKind, setErrorKind] = useState<"" | "first" | "more">("");
  /* 重试计数进查询键：失败后重提同一筛选也要真发请求 */
  const [attempt, setAttempt] = useState(0);

  /** 品类只以规范化形态进状态：白名单 + 去重 + 码点排序（顺序不同 = 同一组条件） */
  const setCategories = (next: string[]) => setCategoriesState(normalizeModPartCategories(next));

  const seq = useRef(0);
  const loadingRef = useRef(false);
  /* 设计师索引：key 只在**成功**后认领（designersDoneKey）；在途只占 pending，
     且 pending 绑定发起时的 seq —— 被作品查询作废后（seq 变了）再次进入必须能重新拉取 */
  const designersDoneKey = useRef("");
  const designersPendingKey = useRef("");
  const designersPendingSeq = useRef(-1);
  /** 返回恢复的首帧：跳过挂载默认请求（快照就是离开时的服务端结果） */
  const hydrated = useRef(false);
  const restoredKey = useRef<string | null>(null);
  const scrollRef = useRef(0);
  const navPending = useRef(false);

  /** 当前列表属于哪组条件；渲染、翻页、写快照都以它为准 */
  const ownedKey = useRef("");
  const ownedParams = useRef<QueryParams | null>(null);
  /** 最后一次归属明确的结果（写快照只从这里取，避免"旧列表配新条件"） */
  const lastOwned = useRef<OwnedList | null>(null);

  const currentKey = snapshotKey({
    kind,
    source,
    categories,
    keyword: kwDeb,
    sort: resolveModPartSort(sort),
  });
  const liveKey = useRef(currentKey);
  liveKey.current = currentKey;

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const pageRef = useRef(page);
  pageRef.current = page;
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  /** 写快照时的"当前 tab"快照：设计师 tab 没有作品分页，但离开时仍要记住这个 tab */
  const liveParamsRef = useRef({ kind, categories, keyword: kwDeb, sort: resolveModPartSort(sort) });
  liveParamsRef.current = { kind, categories, keyword: kwDeb, sort: resolveModPartSort(sort) };

  const owned = ownedKey.current === currentKey;

  useEffect(() => {
    const t = setTimeout(() => setKwDeb(keyword.trim()), 300);
    return () => clearTimeout(t);
  }, [keyword]);

  /* ---------- 返回保持：恢复 + 保存 ----------
     必须声明在拉取 effect **之前**：恢复要在挂载后的第一次数据请求之前把条件与已加载页
     摆好，否则默认条件的请求会覆盖快照里的多页结果。 */
  useEffect(() => {
    navPending.current = false;
    let cancelRestore: (() => void) | undefined;
    const snap = readSnapshot(target);
    const preference = readModPartSortPreference();
    /* 首屏排序优先级：合法快照 > 合法本地偏好 > 默认综合。
       快照的排序对应"离开时真正加载过的那组数据"，绝不能被本地偏好改写
       （否则会拿偏好去解释一份按别的排序取回、且已经加载了多页的列表）。 */
    const initialSort = resolveInitialSort(snap?.sort, preference);
    if (snap) {
      const worksKind = snap.kind === "designers" ? null : snap.kind;
      const key = snapshotKey({
        kind: snap.kind,
        source: snap.source,
        categories: snap.categories,
        keyword: snap.keyword.trim(),
        sort: snap.sort,
      });
      setSource(snap.source ?? "all");
      setKind(snap.kind);
      /* 快照条件恰好等于首屏默认条件时，**不要把 categories 换成新数组**：
         setState 的新引用会触发一次多余的重渲染，让下面的拉取 effect 再次运行，
         在 restoredKey 已被消费后多发一次列表请求（02C e2e 实测：默认条件的 v3 快照
         恢复后仍发出 1 次综合查询）。内容相同时返回同一引用，React 直接 bail out。 */
      const sameCategories =
        categories.length === snap.categories.length && categories.every((value, i) => value === snap.categories[i]);
      if (!sameCategories) setCategories(snap.categories);
      setKeyword(snap.keyword);
      setKwDeb(snap.keyword.trim());
      setSort(initialSort);
      setError("");
      setErrorKind("");
      /* 旧投影的「预览态未知」缓存：只恢复筛选/排序条件，列表与分页一律不复用
         （否则 ticket 路径 + pieces=0 的已加工作品会被长期误判为不可预览）。
         有 projection 标记的新快照不受影响——它的 processedKey 缺席 = 确实还在加工。 */
      const stalePreview = worksKind ? snapshotHasUnknownPreviewState(snap) : false;
      if (worksKind && !stalePreview) {
        /* 作品 tab 的快照才认领作品分页归属；设计师 tab 走索引请求，另作一轮 */
        const params: QueryParams = {
          kind: worksKind,
          source: snap.source ?? "all",
          categories: snap.categories,
          keyword: snap.keyword.trim(),
          sort: snap.sort,
        };
        setItems(snap.items);
        setTotal(snap.total);
        setPage(snap.page);
        setMarketPage(snap.marketPage ?? 1);
        setTotalPages(snap.totalPages);
        ownedKey.current = key;
        ownedParams.current = params;
        lastOwned.current = {
          params,
          items: snap.items,
          total: snap.total,
          page: snap.page,
          totalPages: snap.totalPages,
        };
      }
      if (stalePreview) {
        /* 条件与首屏默认一致时不会有状态变化 → 不设 hydrated，让挂载首帧直接按这套条件拉；
           条件不同时先吃掉默认首帧，等条件状态生效后的拉取 effect 再发请求。
           不设 restoredKey：那条分支会跳过请求，和这里的"必须重拉"冲突。 */
        setLoading(true);
        if (key !== currentKey) hydrated.current = true;
      } else {
        restoredKey.current = key;
        /* 挂载后的第一次拉取 effect 只看得到默认状态，必须显式跳过（见下方 consume） */
        hydrated.current = true;
        cancelRestore = restoreListScroll(snap.scroll);
      }
    } else if (initialSort !== DISCOVERY_DEFAULT_SORT) {
      /* 没有返回快照：本地排序偏好生效。用与快照恢复相同的"跳过首帧"机制，
         避免先按默认综合发一次请求、再按偏好发第二次（首屏重复查询）。
         合法偏好 = comprehensive 时无需改状态，首次请求就是综合。 */
      setSort(initialSort);
      hydrated.current = true;
    }

    const save = () => {
      const ownedResult = lastOwned.current;
      const live = liveParamsRef.current;
      /* 设计师 tab：没有作品分页，但仍要记住"离开时停在这个 tab" */
      const onDesigners = live.kind === "designers";
      if (!ownedResult && !onDesigners) return; // 从没拿到过归属明确的结果：不写半成品快照
      const payload: DiscoverySnapshot = onDesigners
        ? {
            kind: "designers",
            categories: live.categories,
            keyword: live.keyword,
            sort: live.sort,
            projection: SNAPSHOT_PROJECTION,
            items: [],
            total: 0,
            page: 1,
            totalPages: 1,
            scroll: scrollRef.current,
          }
        : {
            /* 只写"最后归属明确"的那组条件与数据：条件已变但结果还没到时不写，
               避免把旧列表配新条件存进快照 */
            kind: ownedResult!.params.kind,
            source: ownedResult!.params.source,
            categories: ownedResult!.params.categories,
            keyword: ownedResult!.params.keyword,
            sort: ownedResult!.params.sort,
            projection: SNAPSHOT_PROJECTION,
            items: ownedResult!.items,
            total: ownedResult!.total,
            page: ownedResult!.page,
            totalPages: ownedResult!.totalPages,
            ...(marketPageRef.current > 1 ? { marketPage: marketPageRef.current } : {}),
            scroll: scrollRef.current,
          };
      try {
        if (!savesSearches()) return;
        window.sessionStorage.setItem(target ? STORE_KEY + ":" + target : STORE_KEY, JSON.stringify(payload));
        /* v3 已写入：清掉 v2 / v1，避免多代快照长期并存（读取顺序 v3 → v2 → v1，兜底仍在） */
        window.sessionStorage.removeItem(LEGACY_STORE_KEY_V2);
        window.sessionStorage.removeItem(LEGACY_STORE_KEY_V1);
      } catch {
        /* 隐私模式写不进：放弃保持，不挡浏览 */
      }
    };
    window.addEventListener("pagehide", save);
    return () => {
      cancelRestore?.();
      window.removeEventListener("pagehide", save);
      save();
    };
    // 仅挂载/卸载：快照读写不进依赖环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    /* 恢复后的第一次 effect：无论落到哪个分支都先吃掉这个一次性标记，
       避免它把之后用户主动切分类/排序的请求也一起吞掉 */
    const skipHydrated = hydrated.current;
    if (skipHydrated) {
      hydrated.current = false;
      /* 快照条件恰好等于默认条件时不会有第二次 effect：
         这里就把 restoredKey 清掉，否则用户以后切回同一条件会被误判为"恢复首帧"而不拉取 */
      if (restoredKey.current === currentKey) restoredKey.current = null;
    }

    if (!featureFlags.modPartsIndex) return;
    /* 设计师 tab：与作品筛选正交，只在切入该 tab / 重试时拉一次索引。
       复用条件 = **成功完成且当前有效**；发起时只占用 pending（绑定发起代次 seq），
       被作品查询作废后（seq 前进）再次进入会重新拉取，失败也不会永久封死。 */
    if (kind === "designers") {
      const key = `designers|${attempt}`;
      /* ① 命中成功缓存：直接复用，但必须**接管这次进入**——
         作废其他在途请求的代次，并清掉它们留下的 loading / error / errorKind。
         否则设计师列表会继承作品查询的"加载中"或"加载失败"（列表被错误态挡住）。 */
      if (designersDoneKey.current === key) {
        seq.current++;
        loadingRef.current = false;
        setLoading(false);
        setError("");
        setErrorKind("");
        return;
      }
      /* ② 同一代次下的同一 key 仍在途：等它回来即可，不动状态 */
      const pendingSameKey = designersPendingKey.current === key && designersPendingSeq.current === seq.current;
      if (pendingSameKey) return;
      designersPendingKey.current = key;
      const my = ++seq.current;
      designersPendingSeq.current = my;
      loadingRef.current = true;
      setLoading(true);
      setError("");
      setErrorKind("");
      /* strict：真实网络失败要冒泡成"错误 + 重试"，不能伪装成"没有设计师" */
      listModPartDesigners(undefined, { strict: true })
        .then((list) => {
          if (my !== seq.current) return;
          setDesigners(list);
          /* 只有成功才认领，后续进入同一 tab / 同一重试轮次直接复用 */
          designersDoneKey.current = key;
        })
        .catch(() => {
          if (my !== seq.current) return;
          setError("设计师加载失败，请重试。");
          setErrorKind("first");
        })
        .finally(() => {
          /* 只释放自己占的那次 pending：若已被更新的设计师请求接管，不能清掉别人的 */
          if (designersPendingSeq.current === my) {
            designersPendingKey.current = "";
            designersPendingSeq.current = -1;
          }
          if (my === seq.current) {
            loadingRef.current = false;
            setLoading(false);
          }
        });
      return;
    }
    if (skipHydrated) return;
    /* 恢复的首帧：不重拉，同时把可能残留的 loading 收干净 */
    if (restoredKey.current === currentKey) {
      restoredKey.current = null;
      seq.current++;
      loadingRef.current = false;
      setLoading(false);
      return;
    }

    setMarketPage(1);
    const key = currentKey;
    const params: QueryParams = {
      kind,
      source,
      categories,
      keyword: kwDeb,
      sort: resolveModPartSort(sort),
    };
    const my = ++seq.current;
    loadingRef.current = true;
    setLoading(true);
    setError("");
    setErrorKind("");
    /* 注意：**不在这里清空 items**。归属未确立期间保留上一组条件的列表（界面由
       "加载中…" 明确标识，翻页与写快照都被归属校验挡住）——这样用户在排序/筛选
       切换瞬间点进详情，快照仍会写"最后归属明确"的那组条件，不会错配。
       结果回来后才整体替换。 */

    // 纯外链查询使用本地目录，不等待站内接口，也不继承站内分页。
    const request = externalOnly(source)
      ? Promise.resolve({ parts: [] as ModPart[], totalItems: 0, page: 1, totalPages: 1 })
      : listModPartsPage({ page: 1, perPage: PER_PAGE, kitId, fitScope, ...params, strict: true });
    request.then((r) => {
        if (my !== seq.current) return;
        if (liveKey.current !== key) return;
        ownedKey.current = key;
        ownedParams.current = params;
        setItems(r.parts);
        setTotal(r.totalItems);
        setPage(r.page);
        setTotalPages(r.totalPages);
        lastOwned.current = {
          params,
          items: r.parts,
          total: r.totalItems,
          page: r.page,
          totalPages: r.totalPages,
        };
      })
      .catch(() => {
        if (my !== seq.current) return;
        if (liveKey.current !== key) return;
        /* 失败**不认领**新条件：旧列表继续按旧条件存在，错误单独呈现、翻页继续被挡；
           否则会出现"旧列表配新条件"的混合态，快照也会跟着写错。 */
        setErrorKind("first");
        setError("改件加载失败，请重试。");
      })
      .finally(() => {
        if (my === seq.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      });
    // 条件全部体现在 currentKey 里，逐个列出便于阅读
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, source, categories, kwDeb, sort, attempt, currentKey]);

  function loadMore() {
    if (kind === "designers") return;
    if (loading || loadingRef.current) return;
    const params = ownedParams.current;
    const key = ownedKey.current;
    /* 归属校验：列表不属于当前条件时不允许翻页 */
    if (!params || key !== currentKey) return;
    const currentPage = pageRef.current;
    /* 服务端分页终止条件：页码到达 totalPages 就停（不靠去重后的条数比较） */
    if (currentPage <= 0 || currentPage >= totalPagesRef.current) return;

    const my = ++seq.current;
    loadingRef.current = true;
    setLoading(true);
    setError("");
    setErrorKind("");
    listModPartsPage({ page: currentPage + 1, perPage: PER_PAGE, kitId, fitScope, ...params, strict: true })
      .then((r) => {
        if (my !== seq.current) return;
        if (ownedKey.current !== key || liveKey.current !== key) return;
        const seen = new Set(itemsRef.current.map((p) => p.id));
        const merged = [...itemsRef.current, ...r.parts.filter((p) => !seen.has(p.id))];
        setItems(merged);
        setTotal(r.totalItems);
        setPage(r.page);
        setTotalPages(r.totalPages);
        lastOwned.current = {
          params,
          items: merged,
          total: r.totalItems,
          page: r.page,
          totalPages: r.totalPages,
        };
      })
      .catch(() => {
        /* 失败不推进页码：保留已有结果，重试仍读同一页 */
        if (my !== seq.current) return;
        if (ownedKey.current !== key || liveKey.current !== key) return;
        setErrorKind("more");
        setError("加载更多失败，请重试。");
      })
      .finally(() => {
        if (my === seq.current) {
          loadingRef.current = false;
          setLoading(false);
        }
      });
  }

  useEffect(() => {
    const refresh = () => {
      if (!loadingRef.current && navigator.onLine) setAttempt(value => value + 1);
    };
    window.addEventListener("lemo:pull-refresh", refresh);
    return () => window.removeEventListener("lemo:pull-refresh", refresh);
  }, []);

  function retry() {
    setError("");
    if (errorKind === "more") {
      /* 翻页失败：页码没推进，重试读同一页，不整页重拉 */
      setErrorKind("");
      loadMore();
      return;
    }
    setErrorKind("");
    setAttempt((a) => a + 1);
  }

  function clearFilters() {
    setSource("all");
    setKind("all");
    setCategories([]);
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

  /** UI 主动切换排序 = 记住这台设备的选择（只写合法枚举）；快照/偏好恢复路径不经过这里 */
  function chooseSort(next: ModPartSort) {
    setSort(next);
    writeModPartSortPreference(next);
  }

  /* 归属不明且没有错误时一律按"加载中"呈现（保留的旧列表由加载指示器明确标识）；
     设计师 tab 不走作品归属，只看自己的 loading */
  const displayLoading = loading || (kind !== "designers" && !owned && !errorKind);

  return {
    kind,
    setKind,
    source,
    setSource,
    categories,
    setCategories,
    keyword,
    setKeyword,
    sort,
    setSort: chooseSort,
    marketPage,
    moreMarket: () => setMarketPage(n => n + 1),
    items,
    designers,
    total,
    loading: displayLoading,
    /** 正在按新条件加载：展示的是上一组条件的列表（有明确标识，且已禁用翻页） */
    stale: kind !== "designers" && !owned && !errorKind && items.length > 0,
    /** 新条件加载失败但旧列表还在：提示"当前是上一次成功结果"，与"加载中"分开 */
    staleError: kind !== "designers" && !owned && errorKind === "first" && items.length > 0,
    error,
    hasMore:
      kind !== "designers" &&
      owned &&
      !displayLoading &&
      errorKind !== "more" &&
      page > 0 &&
      page < totalPages,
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
