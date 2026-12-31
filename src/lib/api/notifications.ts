import { sharedAccount, toolsOnly } from "@/lib/api/core/site-routing";
import { invalidateSiteCursor, readSiteCursor, watchSiteTopic } from "@/lib/api/core/site-refresh";
import { pb, sessionUserId } from "../pocketbase";
import { notificationSchema, parseRow } from "../schemas";
import type { AppNotification } from "../types";
import { featureFlags, internationalEdition, isPublicationId } from "../config";
import { createIsolatedRealtime } from "../isolatedRealtime";
import { listRows, q, remoteBoot, rk, withId, type Row } from "./core";

// 首页徽标也导入本文件，国际会话和图文查询只按需加载。
async function notificationSource() {
  if (!internationalEdition) return null;
  return (await import("./publication-notifications")).notificationSource();
}

export type NotificationFilter = "all" | "feedback" | "follow" | "comment";

type LegacyCursor = { created: string; recordId: string };
type NotificationCursor = { legacy?: LegacyCursor | null; publication: number | null; scope?: string };
export type NotificationItem = AppNotification & {
  recordId?: string;
  event?: number;
  scope?: string;
  created: string;
  target?: { href: string; title?: string } | null;
};
export type NotificationPage = {
  items: NotificationItem[];
  next: NotificationCursor | null;
  latest: string;
  publication?: { latest: number; read: number; scope: string };
};

export function getNotificationHref(notification: AppNotification): string | undefined {
  if (toolsOnly || !notification.postId) return undefined;
  const id = encodeURIComponent(notification.postId);
  const anchor = notification.kind === "comment" ? "#lm-comments" : "";
  if (notification.targetType === "owned") return `/collectibles/${id}${anchor}`;
  if (notification.targetType === "kit" && notification.postId.startsWith("kit:"))
    return sharedAccount ? `/tags?type=kit&value=${id}${anchor}` : undefined;
  if (notification.targetType === "kit") return `/kits/${id}${anchor}`;
  if (notification.targetType === "mod_part") return featureFlags.modPartsIndex ? `/mod-parts/${id}${anchor}` : undefined;
  if (!notification.targetType || notification.targetType === "post") return `/posts/${id}${anchor}`;
}

async function targetIndex(items: NotificationItem[]) {
  const posts = new Set<string>();
  const owned = new Set<string>();
  const kits = new Set<string>();
  const parts = new Set<string>();
  const people = new Set<string>();
  for (const item of items) {
    if (item.postId && getNotificationHref(item)) (item.targetType === "owned" ? owned : item.targetType === "kit" ? kits : item.targetType === "mod_part" ? parts : posts).add(item.postId);
    if (item.kind === "follow" && item.actorId) people.add(item.actorId);
  }
  const query = (collection: string, key: string, ids: Set<string>, fields: string, condition = "") =>
    ids.size ? listRows(collection, `(${[...ids].map((id) => `${key}=${q(id)}`).join(" || ")})${condition}`, "", fields)
      : Promise.resolve([]);
  const siteKeys = [...kits].filter(id => id.startsWith("kit:"));
  for (const id of siteKeys) kits.delete(id);
  const [postRows, partRows, userRows, kitRows, ownedRows, localKits] = await Promise.all([
    query("posts", "legacyId", posts, "legacyId,title", ' && status="published"'),
    query("mod_parts", "id", parts, "id,title", ' && status="published"'),
    query("users", "id", people, "id,handle"),
    query("kits", "id", kits, "id,name"),
    query("owned_models", "id", owned, "id,modelName"),
    siteKeys.length ? import("./cabinet/modTags").then(m=>m.siteKitBatch(siteKeys)).catch(()=>[]) : [],
  ]);
  for (const row of localKits) kitRows.push({id:row.id,name:row.title});
  return {
    posts: new Map(postRows.map((row) => [String(row.legacyId), String(row.title ?? "")])),
    owned: new Map(ownedRows.map(row => [String(row.id), String(row.modelName ?? "")])),
    kits: new Map(kitRows.map((row) => [String(row.id), String(row.name ?? "")])),
    parts: new Map(partRows.map((row) => [String(row.id), String(row.title ?? "")])),
    people: new Map(userRows.map((row) => [String(row.id), String(row.handle ?? "")])),
  };
}

function attachTarget(item: NotificationItem, targets: Awaited<ReturnType<typeof targetIndex>>): NotificationItem {
  if (item.kind === "follow" && item.actorId) {
    const handle = targets.people.get(item.actorId);
    return { ...item, target: handle ? { href: `/u/${encodeURIComponent(handle)}` } : null };
  }
  if (!item.postId) return item;
  const href = getNotificationHref(item);
  const byId = item.targetType === "owned" ? targets.owned : item.targetType === "kit" ? targets.kits : item.targetType === "mod_part" ? targets.parts : targets.posts;
  const title = byId.get(item.postId);
  return { ...item, target: href && title !== undefined ? { href, title } : null };
}

export async function refreshNotificationTarget(item: NotificationItem, ownerId: string) {
  if (sessionUserId() !== ownerId) throw new Error("登录已失效");
  if (toolsOnly) return null;
  if (item.event || (internationalEdition && item.postId && isPublicationId(item.postId, item.targetType))) {
    const source = await notificationSource();
    if (!source || !item.event || source.scope !== item.scope) return null;
    const [row] = (await source.list(0, item.event)).items;
    const href = getNotificationHref(item);
    return source.current() && row && row.post === item.postId && href ? { href, title: row.title } : null;
  }
  return attachTarget(item, await targetIndex([item])).target;
}

// 列表、未读和实时提醒使用同一范围。国内保留系统与审核消息，不查询关联社区内容。
export function notificationFilter(ownerId: string) {
  return `ownerId=${q(ownerId)}` + (toolsOnly ? ' && kind="system"' : "");
}

/** 以写入时间和记录 ID 分页，聚合通知刷新展示时间不会移动翻页边界。 */
async function legacyPage(ownerId: string, before: LegacyCursor | undefined, category: NotificationFilter) {
  if (!(await remoteBoot()) || sessionUserId() !== ownerId) throw new Error("暂时无法连接通知服务");
  const collection = pb().collection("notifications");
  const mine = notificationFilter(ownerId);
  const kind = category === "all" ? "" : category === "feedback" ? ' && kind="like"' : ` && kind=${q(category)}`;
  const boundary = before
    ? ` && (created<${q(before.created)} || (created=${q(before.created)} && id<${q(before.recordId)}))` : "";
  const [res, newest] = await Promise.all([
    collection.getList<Row>(1, 31, {
      filter: mine + kind + boundary, sort: "-created,-id", skipTotal: true, requestKey: rk(),
      ...(toolsOnly ? { fields: "id,legacyId,kind,text,time,created" } : {}),
    }),
    !before && category !== "all" ? collection.getList<Row>(1, 1, {
      filter: mine, fields: "created", sort: "-created,-id", skipTotal: true, requestKey: rk(),
    }) : null,
  ]);
  const page = res.items.slice(0, 30);
  const tail = page.at(-1);
  const items = page.flatMap((row) => {
    if (toolsOnly && row.kind !== "system") return [];
    const item = parseRow(notificationSchema, withId(toolsOnly ? {
      id: row.id, legacyId: row.legacyId, kind: row.kind, text: row.text, time: row.time,
    } : row));
    return item && !(internationalEdition && item.postId && isPublicationId(item.postId, item.targetType)) ? [{ ...item, recordId: String(row.id), created: String(row.created) }] : [];
  });
  const targets = toolsOnly ? null : await targetIndex(items);
  if (sessionUserId() !== ownerId) throw new Error("登录已失效");
  return {
    items: targets ? items.map((item) => attachTarget(item, targets)) : items,
    next: tail && res.items.length > 30 ? { created: String(tail.created), recordId: String(tail.id) } : null,
    latest: String((newest ? newest.items[0] : toolsOnly ? items[0] : page[0])?.created ?? ""),
  };
}

// 各自分页，仅合并展示。未消费的行由各自游标重新读取，不用国际事件号拼原站查询。
export async function getNotifications(
  ownerId: string, before?: NotificationCursor, category: NotificationFilter = "all",
): Promise<NotificationPage> {
  if (sessionUserId() !== ownerId) throw Error("登录已失效");
  const source = await notificationSource();
  if (sessionUserId() !== ownerId) throw Error("登录已失效");
  if (before && before.scope !== source?.scope) throw Error("通知会话已变化");
  const [legacy, local] = await Promise.all([
    before?.legacy === null ? null : legacyPage(ownerId, before?.legacy, category),
    before?.publication === null ? null : source?.list(before?.publication),
  ]);
  if (sessionUserId() !== ownerId || (source && !source.current())) throw Error("登录已失效");
  const include = category === "all" || category === "comment";
  const events: NotificationItem[] = !include || !local ? [] : local.items.map(row => {
    const time = new Date(row.created).toISOString();
    const item: NotificationItem = {
      id: "publication:" + row.event, event: row.event, scope: source?.scope,
      created: time, time, kind: "comment", postId: row.post, targetType: "post",
      text: row.reply ? "有人回复了你的评论" : "有人评论了你的图文",
    };
    return { ...item, target: { href: getNotificationHref(item)!, title: row.title } };
  });
  const old = legacy?.items ?? [];
  const items: NotificationItem[] = [];
  let i = 0, j = 0;
  while (items.length < 30 && (i < old.length || j < events.length)) {
    if (i === old.length || (j < events.length && events[j].time > old[i].created.replace(" ", "T")))
      items.push(events[j++]);
    else items.push(old[i++]);
  }
  const moreOld = i < old.length || !!legacy?.next;
  const moreLocal = include && (j < events.length || !!local?.more);
  const next = moreOld || moreLocal ? {
    scope: source?.scope,
    legacy: i === old.length ? legacy?.next ?? null : i ? { created: old[i-1].created, recordId: old[i-1].recordId! }
      : before?.legacy,
    publication: moreLocal ? events[j-1]?.event ?? before?.publication ?? 0 : null,
  } : null;
  return {
    items, next, latest: legacy?.latest ?? "",
    publication: source && local ? { latest: local.items[0]?.event ?? 0, read: local.read, scope: source.scope } : undefined,
  };
}

export function isUnread(item: NotificationItem, readAt: string, page: NotificationPage | null) {
  return item.event ? item.event > (page?.publication?.read ?? 0) : item.created > readAt;
}

export async function markPublicationSeen(scope: string, through: number) {
  const source = await notificationSource();
  if (!source || source.scope !== scope) throw Error("通知会话已变化");
  return source.mark(through);
}

/** 列表和徽标读取同一个私有游标。旧版存下的秒级游标仍可读。 */
export async function getNotificationReadAt(ownerId: string): Promise<string> {
  if (sessionUserId() !== ownerId) throw new Error("登录已失效");
  const res = sharedAccount ? await readSiteCursor(ownerId) : await pb().collection("user_prefs").getList<Row>(1, 1, {
    filter: `ownerId=${q(ownerId)}`, fields: "notifReadAt", skipTotal: true, requestKey: rk(),
  });
  const value = res.items[0]?.notifReadAt;
  return typeof value === "string" ? value : "";
}

export async function markNotifsSeen(ownerId: string, through: string): Promise<string> {
  if (sessionUserId() !== ownerId) throw new Error("登录已失效");
  const result = await pb().send<{ readAt: string }>("/api/lemo/notifications/read", {
    method: "POST", body: { through }, requestKey: rk(),
  });
  if (sessionUserId() !== ownerId) throw new Error("登录已失效");
  if (sharedAccount) invalidateSiteCursor(ownerId);
  return result.readAt;
}

export async function getNewNotifCount(): Promise<number> {
  const source = await notificationSource();
  if (!source) return legacyCount();
  const [old, local] = await Promise.all([legacyCount(), source.list().catch(() => null)]);
  return source.current() ? old + (local?.unread ?? 0) : 0;
}

async function legacyCount(): Promise<number> {
  if (!(await remoteBoot())) return 0;
  const me = sessionUserId();
  if (!me) return 0;
  try {
    const bound = await getNotificationReadAt(me);
    if (sessionUserId() !== me) return 0;
    const filter = notificationFilter(me) + (bound ? ` && created>${q(bound)}` : "");
    const res = await pb().collection("notifications").getList(1, 1, { filter, requestKey: rk(), ...(sharedAccount || toolsOnly ? { fields: "id" } : {}) });
    return sessionUserId() === me ? res.totalItems : 0;
  } catch {
    return 0;
  }
}

/** 只通知客户端刷新，展示顺序由用户决定何时更新。 */
export async function subscribeNotifications(
  onChange: () => void,
  ownerId = sessionUserId(),
  onReadChange = onChange,
): Promise<() => void> {
  const noop = () => {};
  if (!ownerId || !(await remoteBoot()) || sessionUserId() !== ownerId) return noop;
  const source = await notificationSource();
  if (sessionUserId() !== ownerId) return noop;
  if (sharedAccount) {
    const notes = watchSiteTopic("notifications", ownerId, onChange);
    const read = watchSiteTopic("user_prefs", ownerId, onReadChange);
    return () => { notes(); read(); };
  }
  const { client, stop } = createIsolatedRealtime();
  const notify = () => { if (sessionUserId() === ownerId) onChange(); };
  const refresh = () => { if (!document.hidden && sessionUserId() === ownerId) onReadChange(); };
  const watch = () => {
    if (!source || typeof window === "undefined") return stop;
    const timer = window.setInterval(refresh, 60000);
    if (onChange === onReadChange) window.addEventListener("lemo:publication-read", notify);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("lemo:publication-read", notify);
      stop();
    };
  };
  try {
    await client.collection("notifications").subscribe("*", notify, { filter: notificationFilter(ownerId), requestKey: rk() });
    await client.collection("user_prefs").subscribe("*", () => {
      if (sessionUserId() === ownerId) onReadChange();
    }, { filter: `ownerId=${q(ownerId)}`, requestKey: rk() });
    await client.realtime.subscribe("PB_CONNECT", () => {
      notify();
      if (onReadChange !== onChange && sessionUserId() === ownerId) onReadChange();
    });
    if (sessionUserId() === ownerId) return watch();
  } catch {
    // 拉取失败的重试与实时连接独立。
  }
  if (source && sessionUserId() === ownerId) return watch();
  stop();
  return noop;
}
