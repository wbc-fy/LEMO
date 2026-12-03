import type { PrivateMessageRow } from "@/lib/types";

function compareMessages(left: PrivateMessageRow, right: PrivateMessageRow) {
  if (left.created !== right.created) return left.created < right.created ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/** 历史、发送回包、实时事件都按同一顺序合并。 */
export function mergeChatMessages(current: PrivateMessageRow[], incoming: PrivateMessageRow[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return byId.size === current.length ? current : [...byId.values()].sort(compareMessages);
}

type MessageTime = Pick<PrivateMessageRow, "created">;

function localDate(created: string) {
  return new Date(created.replace(" ", "T"));
}

export function startsChatTimeGroup(message: MessageTime, previous?: MessageTime) {
  if (!previous) return true;
  const now = localDate(message.created);
  const before = localDate(previous.created);
  return now.toDateString() !== before.toDateString() || now.getTime() - before.getTime() >= 5 * 60 * 1000;
}

export function formatChatTime(created: string) {
  const date = localDate(created);
  const time = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (date.toDateString() === new Date().toDateString()) return `今天 ${time}`;
  return `${date.toLocaleDateString("zh-CN")} ${time}`;
}
