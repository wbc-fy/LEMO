/**
 * 黑名单页（指南 33）纯函数契约：
 * 行标题回落、解除移除、失败回滚插回原位、确认文案。
 */
import { describe, expect, it } from "vitest";
import {
  BLOCK_ROW_SUBTITLE,
  blockDisplayName,
  removeBlockRow,
  restoreBlockRow,
  unblockConfirmCopy,
} from "../../src/features/blocks/blocksModel";
import type { BlockEntry } from "../../src/lib/types";

const make = (over: Partial<BlockEntry> & { id: string; blockedId: string }): BlockEntry => ({
  blockerId: "me",
  user: null,
  created: "2026-12-01 10:00:00.000Z",
  ...over,
});

describe("blockDisplayName", () => {
  it("优先昵称，其次乐模号，最后回落「用户 + id 前 6 位」", () => {
    expect(blockDisplayName(make({ id: "b1", blockedId: "u1", user: { id: "u1", name: "模型用户A", handle: "a" } as never }))).toBe("模型用户A");
    expect(blockDisplayName(make({ id: "b2", blockedId: "u2", user: { id: "u2", name: "", handle: "lemo_b" } as never }))).toBe("lemo_b");
    expect(blockDisplayName(make({ id: "b3", blockedId: "abcdef123456" }))).toBe("用户 abcdef");
  });

  it("空昵称/空乐模号都不会渲染成空白行", () => {
    const name = blockDisplayName(make({ id: "b4", blockedId: "zzzzzz999" }));
    expect(name.trim().length).toBeGreaterThan(0);
  });
});

describe("removeBlockRow / restoreBlockRow", () => {
  const list = [
    make({ id: "r1", blockedId: "u1" }),
    make({ id: "r2", blockedId: "u2" }),
    make({ id: "r3", blockedId: "u3" }),
  ];

  it("解除只移除对应行，其余顺序不变", () => {
    expect(removeBlockRow(list, "r2").map((r) => r.id)).toEqual(["r1", "r3"]);
  });

  it("失败回滚插回原位置（不丢记录、不乱序）", () => {
    const afterRemove = removeBlockRow(list, "r2");
    const restored = restoreBlockRow(afterRemove, list[1], 1);
    expect(restored.map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
  });

  it("回滚幂等：已在列表里不重复插入；越界索引夹到末尾", () => {
    expect(restoreBlockRow(list, list[0], 0).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
    expect(restoreBlockRow([list[0]], list[2], 99).map((r) => r.id)).toEqual(["r1", "r3"]);
    expect(restoreBlockRow([list[2]], list[0], -5).map((r) => r.id)).toEqual(["r1", "r3"]);
  });
});

describe("文案", () => {
  it("副标题与概念图一致：统一「已加入黑名单」", () => {
    expect(BLOCK_ROW_SUBTITLE).toBe("已加入黑名单");
  });

  it("解除确认说明影响（恢复私信、不回恢复历史对话）", () => {
    const copy = unblockConfirmCopy("模型用户A");
    expect(copy.title).toContain("模型用户A");
    expect(copy.body).toContain("私信");
    expect(copy.body).toContain("历史对话");
    expect(copy.confirm).toBe("解除拉黑");
  });
});
