// 图库索引与受权限约束的目录共用核验、排序和品牌去重。向量只由持有图库的读取端提供。
import { brandKey } from "./knowledge/hobby";
import { usable, type KitTagSnapshot, type Tag } from "./kitTags/model";
import type { LookCard } from "./kitLooks";

export type Appearance = {
  id: string;
  identity?: ReturnType<typeof import("./photoRank.server").photoIdentity>;
  key: string;
  brand: string;
  name: string;
  kind: string;
  files: string[];
  image?: string;
  credit?: string;
  tags: KitTagSnapshot;
};
export type LookFeature<T = never> = {
  brand: string;
  entry: Appearance;
  vector?: T;
  signals: Map<string, Tag>;
};

export function describeFeatures(entry: Appearance): LookFeature {
  const signals = new Map<string, Tag>();
  for (const t of entry.tags.tags) {
    if (
      !usable(t) ||
      !["intrinsic", "default", "unknown"].includes(t.scope) ||
      t.category === "legacy" ||
      t.category === "category"
    )
      continue;
    if (
      t.status !== "verified" &&
      (t.status !== "multi_view" || t.evidenceCount < 2)
    )
      continue;
    if (
      entry.tags.conflicts.some((pair) => pair.split(" / ").includes(t.label))
    )
      continue;
    signals.set(t.tagId, t);
  }
  return { entry, brand: brandKey(entry.brand), signals };
}

const minimum = 0.78;
function compare<T>(a: LookFeature<T>, b: LookFeature<T>, similarity?: (a:T,b:T) => number | undefined) {
  const cosine = a.vector && b.vector ? similarity?.(a.vector, b.vector) : undefined;
  const visual = cosine !== undefined;
  // AI 线索不能跨越图片门槛，缺图时只允许两个不同类别的共同人工结论。
  if (visual && cosine < minimum) return;
  const shared = new Map<string, string>();
  let weak = 0;
  for (const [id, t] of a.signals) {
    const other = b.signals.get(id);
    if (!other) continue;
    if (t.status === "verified" && other.status === "verified")
      shared.set(t.category, t.label);
    else weak += Math.min(t.weight, other.weight);
  }
  if (
    !visual &&
    (shared.size < 2 ||
      ![...shared.keys()].some((c) => !["style", "body", "color"].includes(c)))
  )
    return;
  const verified = [...shared.values()].slice(0, 3);
  const strength = visual
    ? Math.min(
        1,
        0.32 +
          2.6 * (cosine - minimum) +
          0.075 * verified.length +
          Math.min(0.035, weak * 0.025),
      )
    : 0.32 + 0.08 * verified.length;
  return { strength, verified, visual };
}
export function rankLooks<T>(source: LookFeature<T>, pool: Iterable<LookFeature<T>>, similarity?: (a:T,b:T) => number | undefined) {
  const hits: LookCard[] = [];
  const a = source.entry;
  if (!source.vector && source.signals.size < 2) return hits;
  for (const item of pool) {
    const b = item.entry;
    if (
      a.id === b.id ||
      source.brand === item.brand ||
      (a.kind && b.kind && a.kind !== b.kind)
    )
      continue;
    const hit = compare(source, item, similarity);
    if (!hit) continue;
    hits.push({
      ...hit,
      id: b.id,
      key: b.key,
      name: b.name,
      brand: b.brand,
      image: b.image,
      credit: b.credit,
    });
  }
  hits.sort((x, y) => y.strength - x.strength || x.id.localeCompare(y.id));
  const selected: LookCard[] = [];
  // 先覆盖不同厂商，再为每个厂商补至两款。
  const seen = new Map<string, number>();
  for (const cap of [1, 2])
    for (const hit of hits) {
      const brand = brandKey(hit.brand);
      if (
        selected.some((s) => s.id === hit.id) ||
        (seen.get(brand) || 0) >= cap
      )
        continue;
      seen.set(brand, (seen.get(brand) || 0) + 1);
      selected.push(hit);
      if (selected.length === 12) return selected;
    }
  return selected;
}
