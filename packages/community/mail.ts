export type Message = {
  id: number; sender: string; recipient: string; body: string; created: number; read: boolean; unread?: number;
};
export type Page = { items: Message[]; hasMore: boolean; unread: number };

export function messageId(id: string) {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error("消息编号无效");
  return Number(id);
}

type ChatCursor = { boundary: number; newest: number; before: string };

export function startChatCursor(id: string) {
  const boundary = id ? messageId(id) : 0;
  return { boundary, newest: boundary, before: "" };
}

// 按消息编号倒序补页。跨多轮补拉时，直到接回旧边界才提交首页的最新编号。
export function planChatPage(cursor: ChatCursor, known: ReadonlySet<number>, page: Page) {
  const { items, hasMore } = page;
  const { boundary, before } = cursor;
  const oldest = items.at(-1)?.id;
  const newest = before ? cursor.newest : Math.max(boundary, items[0]?.id ?? 0);
  const visible = before ? known : new Set(items.map(row => row.id));
  // 只在首页判断隐藏，不能把被新消息挤到下一页的旧消息误判为隐藏。
  const hidden = before ? [] : [...known].filter(id =>
    !visible.has(id) && (!hasMore || (oldest && id >= oldest)));
  const messages = items.filter(row => row.id > boundary).reverse();
  const next = hasMore && oldest && oldest > boundary
    ? { boundary, newest, before: String(oldest) }
    : { boundary: newest, newest, before: "" };
  return { visible, hidden, messages, next };
}
