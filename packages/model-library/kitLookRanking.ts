import type { LookCard } from "./kitLooks";

type Signal = { status: string; category: string; label: string; weight: number };
type Feature<T> = {
  brand: string;
  entry: Pick<LookCard, "id" | "key" | "name" | "brand" | "image" | "credit"> & { kind: string };
  vector?: T;
  signals: ReadonlyMap<string, Signal>;
};

const minimum = 0.78;
function compare<T>(a: Feature<T>, b: Feature<T>, similarity?: (a:T,b:T) => number | undefined) {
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
export function rankLooks<T>(brandKey: (brand: string) => string, source: Feature<T>, pool: Iterable<Feature<T>>, similarity?: (a:T,b:T) => number | undefined) {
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
