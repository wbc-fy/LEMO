import type { PostComment } from "@/lib/types";

/** 只看作者时保留问题作为上下文，同楼的其他回复不参与展示。 */
export function commentGroups(comments: PostComment[], authorId: string, onlyAuthor: boolean) {
  const sorted = [...comments].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const ids = new Set(sorted.map(c => c.id));
  const roots: PostComment[] = [];
  const replies = new Map<string, PostComment[]>();
  for (const c of sorted) {
    if (!c.parentId || !ids.has(c.parentId)) {
      roots.push(c);
    } else if (!onlyAuthor || c.authorId === authorId) {
      const group = replies.get(c.parentId) ?? [];
      group.push(c);
      replies.set(c.parentId, group);
    }
  }
  return {
    visibleFloors: onlyAuthor ? roots.filter(c => c.authorId === authorId || replies.has(c.id)) : roots,
    childrenOf: (id: string) => replies.get(id) ?? [],
  };
}
