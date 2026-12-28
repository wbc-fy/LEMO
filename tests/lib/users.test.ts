/**
 * 搜索页「用户」分组的纯函数契约：三种排序的优先级与纯函数性。
 * （服务端 SQL 排序在同名钩子测试里断言；这里守前端本地/演示分支与口径一致。）
 */
import { describe, expect, it, vi } from "vitest";
import { sortUsers, searchUsersPage } from "../../src/lib/api/modparts/userSearch";

const entry = (over: {
  id: string;
  name: string;
  worksCount: number;
  official?: boolean;
  codes?: string[];
  lastWorkAt?: string;
}) => ({ handle: over.id, ...over });

describe("sortUsers", () => {
  const list = [
    entry({ id: "a", name: "阿尔法", worksCount: 5, official: false, lastWorkAt: "2026-12-01" }),
    entry({ id: "b", name: "白昼工作室", worksCount: 0, official: true, lastWorkAt: "2026-10-01" }),
    entry({ id: "c", name: "星轨造物", worksCount: 9, official: false, codes: ["certified"], lastWorkAt: "2026-11-01" }),
  ];

  it("推荐：认证设计师优先，其次官方，再看作品数", () => {
    expect(sortUsers(list, "recommend").map((u) => u.id)).toEqual(["c", "b", "a"]);
  });

  it("最新：按最近作品时间降序（没有作品的排后）", () => {
    expect(sortUsers(list, "latest").map((u) => u.id)).toEqual(["a", "c", "b"]);
  });

  it("作品数：按公开作品数降序", () => {
    expect(sortUsers(list, "works").map((u) => u.id)).toEqual(["c", "a", "b"]);
  });

  it("不改原数组（纯函数）", () => {
    const snapshot = list.map((u) => u.id);
    sortUsers(list, "recommend");
    expect(list.map((u) => u.id)).toEqual(snapshot);
  });
});

vi.mock("../../src/lib/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/lib/api/core")>(),
  remoteBoot: async () => false,
  isIntentionalMock: () => true,
}));

it("演示账号的官方标识不冒充认证，旧种子保留公开作品", async () => {
  const page = await searchUsersPage({ keyword: "suzaku", strict: true });
  const author = page.users.find(user => user.handle === "suzaku");
  expect(author).toMatchObject({ official: true, codes: [] });
  expect(author?.works.length).toBeGreaterThan(0);
  expect(author?.works.every(work => work.authorId === author.id)).toBe(true);
});
