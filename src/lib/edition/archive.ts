import { listRowsByIds } from "@/lib/api/core";
import { internationalEdition } from "@/lib/config";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { parsePBDate } from "@/lib/utils";
import { resolvePeople } from "./session";

type HistoryRow = {
  id: string; senderId: string; recipientId: string; text: string; created: string;
};
export type ArchiveCursor = Pick<HistoryRow, "id" | "created">;
export type ArchiveItem = ArchiveCursor & { peerId: string; name: string; text: string; mine: boolean };

function verify(owner: string, token: string) {
  if (!internationalEdition || !owner || sessionUserId() !== owner ||
      !token.startsWith("lweb_") || pb().authStore.token !== token) throw new Error("登录状态已变化");
}

/** 只用浏览器直连国内 PB。保留原始 created 作翻页游标，不把内容写入本地存储。 */
export async function readArchive(owner: string, signal: AbortSignal, before?: ArchiveCursor) {
  const client = pb();
  const token = client.authStore.token;
  verify(owner, token);
  const page = await client.send<{ items: HistoryRow[]; hasMore: boolean }>("/api/lemo/international/history", {
    method: "GET", requestKey: null, signal, cache: "no-store", redirect: "error",
    ...(before ? { query: { before: before.id, time: before.created } } : {}),
  });
  verify(owner, token);
  signal.throwIfAborted();
  const peers = page.items.map(row => {
    if (!row.id || !Number.isFinite(parsePBDate(row.created))) throw new Error("历史私信记录不完整");
    if (row.senderId === owner) return row.recipientId;
    if (row.recipientId === owner) return row.senderId;
    throw new Error("历史私信账号不匹配");
  });
  const people = await listRowsByIds("users", peers, "id,name,handle").catch(() => []);
  verify(owner, token);
  signal.throwIfAborted();
  const names = new Map(people.map(row => [String(row.id), String(row.name || row.handle || "")]));
  const items = page.items.map((row, index): ArchiveItem => ({
    id: row.id, created: row.created, text: row.text, mine: row.senderId === owner,
    peerId: peers[index], name: names.get(peers[index]) || "模友 " + peers[index].slice(-4),
  }));
  return { items, hasMore: page.hasMore && items.length > 0 };
}

/** 只有用户主动联系时才查社区号。跳转地址不带国内用户 ID、姓名或原私信。 */
export async function archiveContact(owner: string, peerId: string) {
  const token = pb().authStore.token;
  verify(owner, token);
  const subject = (await resolvePeople([peerId], "toCommunity"))[peerId];
  verify(owner, token);
  return subject && /^[a-zA-Z0-9]{32}$/.test(subject) ? subject : null;
}
