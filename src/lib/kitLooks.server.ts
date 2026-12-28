import "server-only";
import { setImmediate } from "node:timers/promises";
import { similarity, type Vector } from "./knowledge/clip";
import { brandKey } from "./knowledge/hobby";
import { usable, type KitTagSnapshot, type Tag } from "./kitTags/model";
import { coverPath } from "./publicKitCovers";
import { listCover } from "./listCover";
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
type Feature = {
  brand: string;
  entry: Appearance;
  vector?: Vector;
  signals: Map<string, Tag>;
};

function mean(views: Vector[]) {
  if (views.length <= 1) return views[0];
  const avg = new Float32Array(512);
  for (const v of views)
    for (let i = 0; i < 512; i++) avg[i] += v.bytes[i] / v.norm;
  const max = avg.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  if (!max) return;
  const bytes = Int8Array.from(avg, (x) => Math.round((127 * x) / max));
  return { bytes, norm: Math.sqrt(bytes.reduce((sum, x) => sum + x * x, 0)) };
}
// 以整款的多个视角为准，至少三张图时去掉明显偏离其余视角的展示图。
export function representative(views: Vector[]) {
  const first = mean(views);
  if (!first || views.length < 3) return first;
  const central = views.filter((v) => similarity(v, first) >= 0.65);
  return central.length > views.length / 2 && central.length < views.length
    ? mean(central)
    : first;
}
export function describeLook(
  entry: Appearance,
  bank?: Map<string, Vector>,
): Feature {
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
  const views = bank
    ? [...new Set(entry.files)].flatMap((file) => bank.get(file) ?? [])
    : [];
  return {
    entry,
    brand: brandKey(entry.brand),
    signals,
    vector: representative(views),
  };
}
const minimum = 0.78;
function compare(a: Feature, b: Feature) {
  const visual = !!(a.vector && b.vector);
  const cosine = visual ? similarity(a.vector!, b.vector!) : 0;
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
export function nearest(source: Feature, pool: Iterable<Feature>) {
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
    const hit = compare(source, item);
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
let cache:
  | {
      entries: Map<string, Appearance>;
      bank?: Map<string, Vector>;
      task: Promise<Map<string, Feature>>;
    }
  | undefined;
export async function recommendations(
  id: string,
  entries: Map<string, Appearance>,
  bank?: Map<string, Vector>,
) {
  if (!entries.has(id)) return [];
  if (cache?.entries !== entries || cache.bank !== bank) {
    const task = (async () => {
      const result = new Map<string, Feature>();
      for (const [key, entry] of entries) {
        if (result.size % 128 === 0) await setImmediate();
        result.set(key, describeLook(entry, bank));
      }
      return result;
    })();
    cache = { entries, bank, task };
  }
  const pool = await cache.task;
  return nearest(pool.get(id)!, pool.values());
}
export function lookFiles(id: string, images: string[]) {
  return images
    .filter((path) => path.startsWith(coverPath + id + "-"))
    .map((path) => path.slice(coverPath.length));
}
export const thumb = (files: string[]) =>
  files.length ? listCover(coverPath + files[0]) : undefined;
