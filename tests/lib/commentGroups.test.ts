import { expect, it } from "vitest";
import { commentGroups } from "../../src/features/feed/commentGroups";

const row = (id: string, authorId: string, parentId?: string) => ({
  id, authorId, parentId, authorName: authorId, text: id, time: id,
});
const comments = [row("4", "op", "1"), row("1", "a"), row("2", "b", "1"),
  row("3", "c"), row("5", "op"), row("6", "op", "gone")];

it("只看作者保留提问上下文、作者回复和失去父楼的作者评论", () => {
  const group = commentGroups(comments, "op", true);
  expect(group.visibleFloors.map(c => c.id)).toEqual(["1", "5", "6"]);
  expect(group.childrenOf("1").map(c => c.id)).toEqual(["4"]);
});

it("恢复默认后按时间展示所有楼层和回复，不修改输入", () => {
  const group = commentGroups(comments, "op", false);
  expect(group.visibleFloors.map(c => c.id)).toEqual(["1", "3", "5", "6"]);
  expect(group.childrenOf("1").map(c => c.id)).toEqual(["2", "4"]);
  expect(comments[0].id).toBe("4");
});
