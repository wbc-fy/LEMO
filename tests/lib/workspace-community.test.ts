import { expect, it } from "vitest";
import {
  commentNumber, decodeParentId, discussionSubjects, encodeParentId,
} from "@lemo/community/discussion";
import { messageId, planChatPage, startChatCursor } from "@lemo/community/mail";

it("顶层评论、旧楼和社区新楼往返转换保留原编号", () => {
  for (const [local, remote] of [["", ""], ["cmt_2", "old_cmt_2"], ["net_17", "17"]]) {
    expect(encodeParentId(local)).toBe(remote);
    expect(decodeParentId(remote)).toBe(local);
  }
  expect(() => commentNumber("old_17")).toThrow("评论编号无效");
});

it("评论和私信编号只接受规范的正安全整数", () => {
  for (const id of ["", "0", "01", "-1", "1e2", "1.5", " 1", "9007199254740992"]) {
    expect(() => encodeParentId("net_" + id)).toThrow("评论编号无效");
    expect(() => messageId(id)).toThrow("消息编号无效");
  }
  expect(messageId(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  expect(startChatCursor("").boundary).toBe(0);
});

it("只收集作者与回复对象，按首次出现顺序去重并忽略空值", () => {
  const row = { id: 1, author: "a", replyTo: "b", body: "", created: 1, parent: "", status: "published" } as const;
  expect(discussionSubjects([row, { ...row, author: "b", replyTo: "c" }, { ...row, replyTo: "" }]))
    .toEqual(["a", "b", "c"]);
});

function page(ids: number[], hasMore: boolean) {
  const items = ids.map(id => ({ id, sender: "a", recipient: "b", body: "", created: id, read: false }));
  return { items, hasMore, unread: 0 };
}

it("补拉期间保留首页快照和旧边界，接回旧消息才推进游标", () => {
  const first = page([9, 8], true);
  const head = planChatPage(startChatCursor("5"), new Set([5]), first);
  expect(head.next).toEqual({ boundary: 5, newest: 9, before: "8" });
  expect(head.hidden).toEqual([]);
  expect(head.messages.map(row => row.id)).toEqual([8, 9]);
  expect(first.items.map(row => row.id)).toEqual([9, 8]);
  const tail = planChatPage(head.next, head.visible, page([7, 6, 5, 4], true));
  expect(tail.next).toEqual({ boundary: 9, newest: 9, before: "" });
  expect(tail.messages.map(row => row.id)).toEqual([6, 7]);
  expect(tail.visible).toEqual(new Set([9, 8]));
  expect(tail.hidden).toEqual([]);
});

it("只报告首页覆盖范围内消失的消息，空末页也不回退游标", () => {
  const head = planChatPage(startChatCursor("9"), new Set([9, 8, 7]), page([10, 8], true));
  expect(head.hidden).toEqual([9]);
  const empty = planChatPage(head.next, head.visible, page([], false));
  expect(empty.hidden).toEqual([10, 8]);
  expect(empty.next.boundary).toBe(10);
});
