type CommentRow = { id: string; time?: string; parentId?: string; authorId?: string };

/** 只看作者时保留问题作为上下文，同楼的其他回复不参与展示。 */
export function commentGroups<T extends CommentRow>(comments: T[], authorId: string, onlyAuthor: boolean) {
  const sorted = [...comments].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const ids = new Set(sorted.map(c => c.id));
  const roots: T[] = [];
  const replies = new Map<string, T[]>();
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
