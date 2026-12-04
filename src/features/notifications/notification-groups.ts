import type { NotificationItem } from "@/lib/api/notifications";

export function notificationGroups(items: NotificationItem[], now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const date = (item: NotificationItem) => {
    const display = new Date(item.time);
    return Number.isNaN(display.valueOf()) ? new Date(item.created.replace(" ", "T")) : display;
  };
  const groups = new Map<string, { key: string; label: string; items: NotificationItem[] }>();
  for (const item of [...items].sort((left, right) => date(right).valueOf() - date(left).valueOf())) {
    const day = date(item);
    const key = day.toDateString();
    const label = key === now.toDateString() ? "今天" : key === yesterday.toDateString() ? "昨天" : day.toLocaleDateString("zh-CN");
    const previous = groups.get(key);
    if (previous) previous.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  }
  return [...groups.values()];
}
