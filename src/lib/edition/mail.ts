/** 国际版私信适配。站内仍以账号 ID 打开会话，越过国际接口前只保留社区号。 */
import { listRowsByIds, mapUserRow } from "@/lib/api/core";
import type { MessageEvent, MsgCursor } from "@/lib/api/messages";
import { FORUM_USER_FIELDS } from "@/lib/forumProjection";
import { sessionUserId } from "@/lib/pocketbase";
import type { BlockEntry, ConversationCard, MessagesPage, PrivateMessageRow, User } from "@/lib/types";
import { communitySubject, internationalCall, resolvePeople } from "./session";

type Account = { owner: string; subject: string };
type Message = {
  id: number; sender: string; recipient: string; body: string; created: number; read: boolean; unread?: number;
};
type Page = { items: Message[]; hasMore: boolean; unread: number };
const isSubject = (id: string) => /^[a-zA-Z0-9]{32}$/.test(id);

function check(account: Account) {
  if (!account.owner || sessionUserId() !== account.owner || !isSubject(account.subject) ||
      communitySubject() !== account.subject) {
    throw Object.assign(new Error("登录状态已变化，请重新进入国际版"), { status: 401 });
  }
}

function accountFor(owner: string): Account {
  const account = { owner, subject: communitySubject() };
  check(account);
  return account;
}

async function call<T>(account: Account, path: string, data?: object) {
  check(account);
  const result = await internationalCall<T>(path, data);
  check(account);
  return result;
}

async function toCommunity(account: Account, id: string) {
  const subject = isSubject(id) ? id : (await resolvePeople([id], "toCommunity"))[id];
  check(account);
  return subject && isSubject(subject) && subject !== account.subject ? subject : "";
}

// 对方撤回授权后无法再关联公开资料。此时仍可按原社区号查看、隐藏或举报已有私信。
async function contacts(account: Account, subjects: string[]) {
  const ids = await resolvePeople(subjects, "toDomestic");
  check(account);
  const profiles = new Map<string, User>();
  const rows = await listRowsByIds("users", Object.values(ids), FORUM_USER_FIELDS).catch(() => []);
  check(account);
  for (const row of rows) {
    const user = mapUserRow(row);
    profiles.set(user.id, user);
  }
  return (subject: string) => ({ id: ids[subject] || subject, user: profiles.get(ids[subject]) ?? null });
}

function messageId(id: string) {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error("消息编号无效");
  return Number(id);
}

function page(account: Account, peer: string, before = "") {
  if (before) messageId(before);
  return call<Page>(account, "/v1/mail", { peer, before });
}

export async function conversations(owner: string, before?: string) {
  const account = accountFor(owner);
  const result = await page(account, "", before);
  const peer = (row: Message) => row.sender === account.subject ? row.recipient : row.sender;
  const find = await contacts(account, result.items.map(peer));
  const items: ConversationCard[] = result.items.map(row => {
    const person = find(peer(row));
    return {
      peerId: person.id, peer: person.user,
      lastMessage: row.body, lastMessageId: String(row.id),
      lastTime: new Date(row.created).toISOString(), unread: row.unread ?? 0,
    };
  });
  return { items, hasMore: result.hasMore };
}

function bubble(account: Account, peerId: string, peer: string, row: Message): PrivateMessageRow {
  const mine = row.sender === account.subject && row.recipient === peer;
  if (!mine && !(row.sender === peer && row.recipient === account.subject)) throw new Error("会话不匹配");
  return {
    id: String(row.id), senderId: mine ? account.owner : peerId, recipientId: mine ? peerId : account.owner,
    text: row.body, created: new Date(row.created).toISOString(), read: row.read,
    deletedForSender: false, deletedForRecipient: false,
  };
}

export async function messages(owner: string, peerId: string, before?: string): Promise<MessagesPage> {
  const account = accountFor(owner);
  const peer = await toCommunity(account, peerId);
  if (!peer) return { items: [], hasMore: false };
  const result = await page(account, peer, before);
  return { items: result.items.map(row => bubble(account, peerId, peer, row)), hasMore: result.hasMore };
}

export async function send(owner: string, peerId: string, body: string, clientToken: string) {
  const account = accountFor(owner);
  const recipient = await toCommunity(account, peerId);
  if (!recipient) throw new Error("暂时无法联系此用户，请确认对方已开通国际版");
  const result = await call<{ id: number; created: number }>(account, "/v1/messages", { recipient, body, clientToken });
  inbox?.refresh();
  return bubble(account, peerId, recipient, { ...result, sender: account.subject, recipient, body, read: false });
}

export async function markRead(owner: string, peerId: string) {
  const account = accountFor(owner);
  const peer = await toCommunity(account, peerId);
  if (!peer) return 0;
  const { marked } = await call<{ marked: number }>(account, "/v1/mail/read", { peer });
  if (marked) inbox?.refresh();
  return marked;
}

export async function hide(owner: string, id: string) {
  await call(accountFor(owner), "/v1/mail/hide", { id: messageId(id) });
  inbox?.refresh();
}

export async function unread(owner: string) {
  return (await page(accountFor(owner), "")).unread;
}

/** 中断后由前台或联网事件立即补拉。卸载和切号时在途回包不能再触发 UI 事件。 */
function poll(account: Account, read: (live: () => boolean, resumed: boolean) => Promise<void>,
  interval: number, connected?: (value: boolean) => void) {
  let active = true;
  let loading = false;
  let resumed = true;
  const live = () => active && sessionUserId() === account.owner && communitySubject() === account.subject;
  async function refresh() {
    if (!live() || loading || document.hidden || !navigator.onLine) return;
    loading = true;
    try {
      await read(live, resumed);
      resumed = false;
      if (live()) connected?.(true);
    } catch {
      resumed = true;
      if (live()) connected?.(false);
    } finally {
      loading = false;
    }
  }
  const resume = () => { resumed = true; void refresh(); };
  const timer = window.setInterval(refresh, interval);
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  void refresh();
  return {
    refresh,
    stop() {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    },
  };
}

type InboxMode = "alert" | "count" | "list";
type Listener = { mode: InboxMode; notify: () => void };
let inbox: (ReturnType<typeof poll> & Account & { listeners: Set<Listener> }) | undefined;

/** 红点、收件箱和前台提醒共用一个轮询，快照只记录消息序号和未读数。 */
export function watchInbox(owner: string, mode: InboxMode, notify: () => void) {
  const account = accountFor(owner);
  if (!inbox || inbox.owner !== owner || inbox.subject !== account.subject) {
    inbox?.stop();
    const listeners = new Set<Listener>();
    let last = "";
    let count = -1;
    let highest = 0;
    const monitor = poll(account, async (live, resumed) => {
      const result = await page(account, "");
      if (!live()) return;
      const signature = result.items.map(row => row.id + ":" + row.unread).join(",");
      const incoming = !resumed && result.items.some(row =>
        row.id > highest && row.recipient === account.subject && !row.read);
      for (const listener of listeners) {
        const changed = listener.mode === "alert" ? incoming :
          listener.mode === "count" ? count !== result.unread : count !== result.unread || last !== signature;
        if (changed) listener.notify();
      }
      highest = Math.max(highest, result.items[0]?.id ?? 0);
      last = signature;
      count = result.unread;
    }, 12000);
    inbox = { ...monitor, ...account, listeners };
  }
  const monitor = inbox;
  const listener = { mode, notify };
  monitor.listeners.add(listener);
  return () => {
    monitor.listeners.delete(listener);
    if (inbox === monitor && !monitor.listeners.size) {
      monitor.stop();
      inbox = undefined;
    }
  };
}

export async function watchChat(owner: string, peerId: string, cursor: MsgCursor,
  onEvent: (event: MessageEvent) => void, onConnection: (connected: boolean) => void) {
  const account = accountFor(owner);
  const peer = await toCommunity(account, peerId);
  if (!peer) return null;
  let boundary = cursor.id ? messageId(cursor.id) : 0;
  let newest = boundary;
  let before = "";
  let known = new Set(boundary ? [boundary] : []);
  const monitor = poll(account, async live => {
    // 只在连续补齐至旧边界后推进游标，长时间离线的缺口每轮最多补四页。
    for (let batch = 0; batch < 4; batch++) {
      const result = await page(account, peer, before);
      if (!live()) return;
      const oldest = result.items.at(-1)?.id;
      if (!before) {
        newest = Math.max(boundary, result.items[0]?.id ?? 0);
        const visible = new Set(result.items.map(row => row.id));
        for (const id of known) {
          if (!visible.has(id) && (!result.hasMore || (oldest && id >= oldest))) {
            onEvent({ action: "hidden", id: String(id) });
          }
        }
        known = visible;
      }
      for (const row of result.items.slice().reverse()) {
        if (row.id > boundary) onEvent({ action: "new", message: bubble(account, peerId, peer, row) });
      }
      if (!result.hasMore || !oldest || oldest <= boundary) {
        boundary = newest;
        before = "";
        break;
      }
      before = String(oldest);
    }
  }, 5000, onConnection);
  return monitor.stop;
}

export async function setBlocked(owner: string, peerId: string, blocked: boolean) {
  const account = accountFor(owner);
  const subject = await toCommunity(account, peerId);
  if (!subject) return false;
  await call(account, "/v1/block", { subject, blocked });
  return true;
}

export async function hasBlock(owner: string, peerId: string) {
  const account = accountFor(owner);
  const peer = await toCommunity(account, peerId);
  return !!peer && (await call<{ blocked: string[] }>(account, "/v1/blocks")).blocked.includes(peer);
}

export async function mergeBlocks(owner: string, existing: BlockEntry[]) {
  const account = accountFor(owner);
  const { blocked } = await call<{ blocked: string[] }>(account, "/v1/blocks");
  const find = await contacts(account, blocked);
  const result = new Map(existing.map(row => [row.blockedId, row]));
  for (const subject of blocked) {
    const { id, user } = find(subject);
    if (!result.has(id)) result.set(id, { id: "net_" + subject, blockerId: owner, blockedId: id, user });
  }
  return [...result.values()];
}
