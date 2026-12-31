import { expect, it } from "vitest";
import { commentGroups } from "@lemo/community/commentGroups";
import { mergeChatMessages } from "@lemo/community/chat-timeline";

it("原站评论只看作者时保留上层上下文，不翻译或合并原始编号", () => {
  const parent = { id: "1", authorId: "reader", time: "01" };
  const answer = { id: "2", parentId: parent.id, authorId: "author", time: "02" };
  const other = { ...answer, id: "3", authorId: "reader", time: "03" };
  const rows = [other, answer, parent];
  const filtered = commentGroups(rows, "author", true);
  expect(filtered.visibleFloors).toEqual([parent]);
  expect(filtered.childrenOf(parent.id)).toEqual([answer]);
  expect(commentGroups(rows, "author", false).childrenOf(parent.id)).toEqual([answer, other]);
});

it("合并原站私信旧页和实时回包时相同时间按行号排序，重复事件不新增行", () => {
  const sent = { id: "b", created: "2026-01-02 12:00:00.000Z" };
  const first = { ...sent, id: "a" };
  const older = { ...sent, id: "c", created: "2026-01-01 12:00:00.000Z" };
  const result = mergeChatMessages([sent], [first, sent, older, first]);
  expect(result).toEqual([older, first, sent]);
  expect(mergeChatMessages(result, [sent, first])).toBe(result);
});
