/* ---------- 排序（Batch 02A，2026-12-08） ----------
 * 唯一真相源：调用方只能传 `ModPartSort` 三个枚举值，PB 的 sort 字符串**从白名单查表**，
 * 任何外部字符串都不可能拼进查询（无注入面）。三条规则都带 `id` 末位决胜：
 * PB id 唯一且排序稳定 ⇒ 同值行在跨页时不重不漏（B3 退出条件的延续）。
 *
 * 口径（都在现有列上做词典序，不新建字段、不引入推荐引擎）：
 * - 综合：收藏 > 点赞 > 发布时间 > id（收藏是比点赞更强的「想要」信号）
 * - 最新：发布时间 > id（= 既有行为，其它调用方默认仍用它）
 * - 热门：点赞 > 收藏 > 发布时间 > id
 * 真正的加权综合热度需要 score 列（Batch 03 再议）。
 */
export type ModPartSort = "comprehensive" | "latest" | "hot";

/** listModPartsPage 的默认排序保持「最新」：搜索/展柜/公开主页/sitemap 等既有调用方行为不变；
 *  发现页显式传「综合」 */
export const DEFAULT_MODPART_SORT: ModPartSort = "latest";

export const MODPART_SORT_EXPR: Record<ModPartSort, string> = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
};

export function isModPartSort(value: unknown): value is ModPartSort {
  return value === "comprehensive" || value === "latest" || value === "hot";
}

/** 未知/缺省值回落默认排序：排序是展示偏好，坏值不该让整页失败（与快照解析同口径） */
export function resolveModPartSort(value: unknown): ModPartSort {
  return isModPartSort(value) ? value : DEFAULT_MODPART_SORT;
}

/** PB sort 表达式（白名单查表；签名收 unknown 是为了让调用点也能安全透传 UI/快照来的值） */
export function modPartSortExpr(sort: unknown): string {
  return MODPART_SORT_EXPR[resolveModPartSort(sort)];
}

/** 可排序行（PB 摘要行与 mock 行都满足；缺列按 0/空串处理） */
interface SortableRow {
  id: string;
  likeCount?: number;
  favoriteCount?: number;
  created?: string;
}

function descNum(a: number | undefined, b: number | undefined): number {
  return (b ?? 0) - (a ?? 0);
}
function descText(a: string | undefined, b: string | undefined): number {
  const x = a ?? "";
  const y = b ?? "";
  return x < y ? 1 : x > y ? -1 : 0;
}
/** SQLite 默认 BINARY 排序对 ASCII id 等价于码元比较 */
function ascId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 与上表 SQL 等价的比较器（mock 回落与单测用；顺序即服务端结果顺序） */
export function compareModPartRows(a: SortableRow, b: SortableRow, sort?: unknown): number {
  switch (resolveModPartSort(sort)) {
    case "comprehensive":
      return (
        descNum(a.favoriteCount, b.favoriteCount) ||
        descNum(a.likeCount, b.likeCount) ||
        descText(a.created, b.created) ||
        ascId(a.id, b.id)
      );
    case "hot":
      return (
        descNum(a.likeCount, b.likeCount) ||
        descNum(a.favoriteCount, b.favoriteCount) ||
        descText(a.created, b.created) ||
        ascId(a.id, b.id)
      );
    case "latest":
    default:
      return descText(a.created, b.created) || ascId(a.id, b.id);
  }
}

/** 不改入参的稳定排序（mock 离线演示 / 单测） */
export function sortModPartRows<T extends SortableRow>(rows: T[], sort?: unknown): T[] {
  return [...rows].sort((a, b) => compareModPartRows(a, b, sort));
}

export type DesignerSort = "recommend" | "latest" | "works";

/** 纯函数：三种排序（单测见 tests/lib/designers.test.ts）。
 *  推荐 = 官方认证优先 + 作品数降序；最新 = 最近作品时间降序；作品数 = 作品数降序。 */
export function sortDesigners<T extends { official?: boolean; worksCount: number; lastWorkAt?: string; name: string }>(
  list: T[],
  sort: DesignerSort,
  priority: (entry: T) => number = () => 0,
): T[] {
  const copy = [...list];
  if (sort === "latest") {
    return copy.sort((a, b) => (b.lastWorkAt ?? "").localeCompare(a.lastWorkAt ?? "") || b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  if (sort === "works") {
    return copy.sort((a, b) => b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  return copy.sort(
    (a, b) => priority(b) - priority(a) || Number(Boolean(b.official)) - Number(Boolean(a.official)) || b.worksCount - a.worksCount || a.name.localeCompare(b.name)
  );
}

/** 纯函数：代表作按 id 去重后取前 limit 件（不改原数组） */
export function pickRepresentative<T extends { id: string }>(works: T[], limit = 3): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const work of works) {
    if (!work?.id || seen.has(work.id)) continue;
    seen.add(work.id);
    out.push(work);
    if (out.length >= limit) break;
  }
  return out;
}
