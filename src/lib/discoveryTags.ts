import { normalizeSearchTerm } from "./searchTerms";

// 兼容没有审核快照的旧索引。只读同一次检索的快照，避免再次取全库或跨版本混用。
type TagIndex = { entries?: readonly unknown[]; snapshots?: ReadonlyMap<string, { tags: readonly {
  polarity: string; weight: number; label: string;
}[] }> };
export function visualTieBreak(index: TagIndex, keyword: string) {
  const query = normalizeSearchTerm(keyword);
  return (id: string) => {
    const tags = index.snapshots?.get(id)?.tags;
    if (!query || !tags) return 0;
    return tags.reduce((score, tag) => tag.polarity === "present" && tag.weight > 0
      && normalizeSearchTerm(tag.label) === query ? Math.max(score, Math.min(1, tag.weight)) : score, 0);
  };
}
