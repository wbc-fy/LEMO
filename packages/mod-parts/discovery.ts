import type { ModPart } from "@lemo/api-client/domain";
import { isModPartSort, resolveModPartSort, type ModPartSort } from "./sort";

export const PER_PAGE = 24;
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
export interface DiscoverySnapshot<PartSource extends string> {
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

// 兼容旧版快照。分类和来源由产品配置提供，存储读写留在页面。
export function createDiscoverySnapshots<PartSource extends string>({
  externalOnly, sourceLabels, normalizeModPartCategories, DISCOVERY_CATEGORIES, MODPART_CATEGORY_KEYS,
}: {
  externalOnly(source: PartSource): boolean;
  sourceLabels: Record<PartSource, string>;
  normalizeModPartCategories(input: unknown): string[];
  DISCOVERY_CATEGORIES: readonly { key: string }[];
  MODPART_CATEGORY_KEYS: readonly string[];
}) {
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
  function parseDiscoverySnapshot(
    raw: string | null,
    opts: { version?: 1 | 2 | 3 } = {}
  ): DiscoverySnapshot<PartSource> | null {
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
  return { parseDiscoverySnapshot, snapshotKey };
}
