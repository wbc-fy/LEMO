import { z } from "zod";
import { publicNoteId } from "./publication-query";
import type { publicationTransport } from "./session";

type Transport = NonNullable<ReturnType<typeof publicationTransport>>;
const number = z.number().int().positive().safe();
const subject = z.string().regex(/^[A-Za-z0-9]{32}$/);
const parent = z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value)));
const text = z.string().trim().min(1).max(500).refine(value =>
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|[\ud800-\udfff]/u.test(value));
const row = z.object({
  id: number, author: subject, body: text, created: number.max(8640000000000000),
  parent: parent.or(z.literal("")), replyTo: subject.or(z.literal("")),
  status: z.enum(["published", "pending"]),
}).strict();
const pageResult = z.object({
  items: z.array(row).max(50), totalItems: z.number().int().nonnegative().safe(),
}).strict();

function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error("图文讨论暂不可用");
}

// 仅使用社区编号。不给原站用户接口发查询，不把姓名、头像或账号带到国际站。
export async function publicationComments(transport: Transport, id: string, page: number, perPage: number) {
  ensure(transport.discussion && transport.current() && publicNoteId.safeParse(id).success);
  ensure(Number.isInteger(page) && page > 0 && page <= 1000000 &&
    Number.isInteger(perPage) && perPage > 0 && perPage <= 50);
  const result = pageResult.safeParse(await transport.send("discussion", { id, page, perPage }));
  ensure(transport.current() && result.success);
  const { items, totalItems } = result.data;
  ensure(items.length === Math.min(perPage, Math.max(0, totalItems - (page - 1) * perPage)));
  const comments = items.map((item, index) => {
    ensure(!index || items[index - 1].id > item.id);
    ensure(item.parent ? Number(item.parent) < item.id : !item.replyTo);
    const key = "pubc_" + item.id;
    return {
      id: key, rowId: key, authorName: "社区用户", communityAuthor: item.author, text: item.body,
      time: new Date(item.created).toISOString(), pendingReview: item.status === "pending",
      parentId: item.parent && "pubc_" + item.parent,
    };
  });
  return { items: comments, page, perPage, totalItems, totalPages: Math.ceil(totalItems / perPage) };
}

export async function publicationReply(
  transport: Transport, id: string, message: string, parentId = "", replyTo = "",
) {
  ensure(transport.discussion && transport.current() && publicNoteId.safeParse(id).success);
  const body = text.safeParse(message);
  ensure(body.success);
  const root = parentId.slice(5);
  ensure(parentId ? parentId.startsWith("pubc_") && parent.safeParse(root).success &&
    (!replyTo || subject.safeParse(replyTo).success) : !replyTo);
  const result = z.object({ id: number }).strict().safeParse(
    await transport.send("reply", { id, body: body.data, parent: root, replyTo }),
  );
  ensure(transport.current() && result.success && result.data.id > Number(root));
  const key = "pubc_" + result.data.id;
  return { id: key, rowId: key, parentId, communityAuthor: transport.viewer, authorName: "我", text: body.data,
    time: new Date().toISOString(), pendingReview: true };
}
