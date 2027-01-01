import { usable, type KitTagSnapshot } from "./model";
import type { Result } from "@lemo/model-library/tags";

type Item = {id:string; name:string; brand?:string; productNo?:string};
// 共享索引和受限目录使用同一套筛选、统计和分页规则。
export function tagPage<T extends Item>(
  p:URLSearchParams, entries:Iterable<{kit:T}>, snapshots:ReadonlyMap<string, KitTagSnapshot>,
  pictures:(kit:T)=>string[],
):Result<KitTagSnapshot> {
  const id = p.get("id"),
    q = p.get("q")?.trim().toLowerCase() || "",
    tag = p.get("tag"),
    mode = p.get("mode");
  const page = Math.max(1, parseInt(p.get("page") || "1") || 1);
  const rows = [];
  let acceptedAI = 0,
    rejectedAI = 0,
    ai = 0,
    verified = 0,
    conflicts = 0,
    rejected = 0;
  for (const { kit } of entries) {
    if (id && kit.id !== id) continue;
    const s = snapshots.get(kit.id);
    if (
      !s ||
      (q &&
        ![kit.name, kit.brand, kit.productNo, kit.id].some((v) =>
          v?.toLowerCase().includes(q),
        ))
    )
      continue;
    const filtered = s.tags.filter((t) => !tag || t.tagId === tag);
    if (tag && !filtered.length) continue;
    if (
      (mode === "conflict" && !s.conflicts.length) ||
      (mode === "pending" &&
        !filtered.some(
          (t) => t.sources.length === 1 && t.sources[0] === "ai",
        )) ||
      (mode === "empty" && s.tags.some(usable))
    )
      continue;
    if (s.conflicts.length) conflicts++;
    for (const t of filtered) {
      if (t.sources.includes("ai")) {
        ai++;
        if (t.status === "verified") acceptedAI++;
        if (t.status === "rejected") rejectedAI++;
      }
      if (t.status === "verified") verified++;
      if (t.status === "rejected") rejected++;
    }
    rows.push({ ...s, images:pictures(kit), name:kit.name, brand:kit.brand || "" });
  }
  return {
      total: rows.length,
      ai,
      acceptedAI,
      rejectedAI,
      verified,
      conflicts,
      rejected,
      items: rows.slice((page - 1) * 24, page * 24),
    };
}
