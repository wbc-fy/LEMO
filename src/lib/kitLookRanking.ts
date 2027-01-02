// 图库索引与受权限约束的目录共用核验、排序和品牌去重。向量只由持有图库的读取端提供。
import { brandKey } from "./knowledge/hobby";
import { usable, type KitTagSnapshot, type Tag } from "./kitTags/model";
import { rankLooks as rank } from "@lemo/model-library/kitLookRanking";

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

export function rankLooks<T>(source: LookFeature<T>, pool: Iterable<LookFeature<T>>, similarity?: (a:T,b:T) => number | undefined) {
  return rank(brandKey, source, pool, similarity);
}
