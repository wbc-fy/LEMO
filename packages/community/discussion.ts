export type DiscussionRow = {
  id: number;
  author: string;
  body: string;
  created: number;
  parent: string;
  replyTo: string;
  status: "published" | "pending";
};

export function commentNumber(id: string) {
  const number = Number(id.slice(4));
  if (!Number.isSafeInteger(number) || number < 1 || id !== "net_" + number) throw Error("评论编号无效");
  return number;
}

// 接口用 old_ 标记旧楼，页面用 net_ 标记社区新楼。空字符串表示顶层评论。
export function encodeParentId(parentId: string) {
  return parentId.startsWith("net_") ? String(commentNumber(parentId)) : parentId && "old_" + parentId;
}

export function decodeParentId(parent: string) {
  return parent.startsWith("old_") ? parent.slice(4) : parent && "net_" + parent;
}

export function discussionSubjects(items: readonly DiscussionRow[]) {
  return [...new Set(items.flatMap(row => [row.author, row.replyTo]).filter(Boolean))];
}
