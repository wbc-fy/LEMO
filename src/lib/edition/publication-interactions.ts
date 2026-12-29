import { z } from "zod";
import { publicNoteId } from "./publication-query";
import type { publicationTransport } from "./session";

type Transport = NonNullable<ReturnType<typeof publicationTransport>>;
const positive = z.number().int().positive().safe();
const key = z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value)));
const snapshot = z.object({
  likes: z.number().int().nonnegative().safe(),
  liked: z.boolean(),
  reactions: z.record(z.string(), positive),
  mine: z.record(z.string(), z.literal(true)),
}).strict();
const result = z.object({ items: z.record(key, snapshot) }).strict();
const confirmation = z.object({ ok: z.literal(true) }).strict();
const flagReceipt = confirmation.extend({ created: z.boolean() }).strict();
const likeState = snapshot.pick({ liked: true, likes: true }).strict();

// 帖子点赞只认服务端的当前值，不写入旧站的互动队列或本地计数。
export async function publicationLike(transport: Transport, id: string, toggle: boolean) {
  if (!transport.likes || !transport.current() || !publicNoteId.safeParse(id).success || typeof toggle !== "boolean")
    throw Error("笔记点赞暂不可用");
  const state = likeState.safeParse(await transport.send("like", { id, toggle }));
  if (!transport.current() || !state.success || (state.data.liked && !state.data.likes))
    throw Error("笔记点赞状态无效");
  return state.data;
}

const favoriteState = z.object({ favorited: z.boolean(), favorites: z.number().int().nonnegative().safe() }).strict();

export async function publicationFavorite(transport: Transport, id: string, toggle: boolean) {
  if (!transport.favorites || !transport.current() || !publicNoteId.safeParse(id).success || typeof toggle !== "boolean")
    throw Error("笔记收藏暂不可用");
  const state = favoriteState.safeParse(await transport.send("favorite", { id, toggle }));
  if (!transport.current() || !state.success || (state.data.favorited && !state.data.favorites))
    throw Error("笔记收藏状态无效");
  return state.data;
}

export async function flagPublication(transport: Transport, id: string, body: string) {
  if (!transport.reports || !transport.current() || !publicNoteId.safeParse(id).success || !body.trim() || body.length > 300)
    throw Error("笔记举报暂不可用");
  const result = flagReceipt.safeParse(await transport.send("flag", { id, body }));
  if (!transport.current() || !result.success) throw Error("未能确认举报结果");
  return result.data.created;
}

function ensure(valid: unknown): asserts valid {
  if (!valid) throw Error("图文评论互动暂不可用");
}

// 只接受当前国际图文和专属评论编号，不允许旧库编号转为同号新评论。
function target(transport: Transport, id: string, commentId: string) {
  ensure(transport.interactions && transport.current() && publicNoteId.safeParse(id).success);
  ensure(commentId.startsWith("pubc_") && key.safeParse(commentId.slice(5)).success);
  return { id, comment: Number(commentId.slice(5)) };
}

export async function publicationEngagement(
  transport: Transport, id: string, commentId: string | undefined, emojis: readonly string[],
) {
  ensure(transport.interactions && transport.current() && publicNoteId.safeParse(id).success);
  const query = commentId === undefined ? { id, comment: null } : target(transport, id, commentId);
  const parsed = result.safeParse(await transport.send("engagement", query));
  ensure(transport.current() && parsed.success);
  const entries = Object.entries(parsed.data.items);
  ensure(entries.length <= 1000);
  return Object.fromEntries(entries.map(([number, value]) => {
    ensure(query.comment === null || query.comment === Number(number));
    ensure(!value.liked || value.likes > 0);
    ensure(Object.keys(value.reactions).every(emoji => emojis.includes(emoji)));
    ensure(Object.keys(value.mine).every(emoji => Object.hasOwn(value.reactions, emoji)));
    return ["pubc_" + number, value] as const;
  }));
}

export async function reactToPublicationComment(
  transport: Transport, id: string, commentId: string, emoji: string, emojis: readonly string[],
) {
  ensure(emoji === "" || emojis.includes(emoji));
  const data = await transport.send("reaction", { ...target(transport, id, commentId), emoji });
  const parsed = z.object({ active: z.boolean() }).strict().safeParse(data);
  ensure(transport.current() && parsed.success);
  return parsed.data.active;
}

export async function removePublicationComment(transport: Transport, id: string, commentId: string) {
  const data = await transport.send("remove", target(transport, id, commentId));
  ensure(transport.current() && confirmation.safeParse(data).success);
}

export async function reportPublicationComment(transport: Transport, id: string, commentId: string, body: string) {
  ensure(body.trim().length > 0 && body.length <= 300);
  const data = await transport.send("report", { ...target(transport, id, commentId), body });
  ensure(transport.current() && confirmation.safeParse(data).success);
}
