import { beforeEach, describe, expect, it, vi } from "vitest";
import { listBuildModelsAdmin, listKitsAdmin, listModPartsAdmin } from "../../src/lib/api/admin/content";
import { listAllRows, listRows, listRowsByIds } from "../../src/lib/api/core/records";
import { overlayAuthors } from "../../src/lib/api/core/authors";
import { getKits } from "../../src/lib/api/modparts/catalog";
import { getFollowUsers } from "../../src/lib/api/follows";

const db = vi.hoisted(() => ({ read: vi.fn(), owner: "admin" }));
vi.mock("../../src/lib/pocketbase", async (original) => ({
  ...await original<typeof import("../../src/lib/pocketbase")>(),
  sessionUserId: () => db.owner,
  pb: () => ({
    collection: (name: string) => ({
      getList: (...args: unknown[]) => db.read(name, ...args),
    }),
  }),
}));
vi.mock("../../src/lib/api/core", async (original) => ({
  ...await original<typeof import("../../src/lib/api/core")>(),
  remoteBoot: async () => true,
  demoLocal: () => false,
}));

const directory = Array.from({ length: 201 }, (_, i) => ({
  id: `r${String(i).padStart(3, "0")}`, name: "同名", modelId: "同型号", title: "同一时间发布",
  created: "2026-12-01 00:00:00.000Z", authorId: `u${i}`, ownerId: "me", targetId: `u${i}`,
}));

beforeEach(() => {
  db.owner = "admin";
  db.read.mockReset().mockImplementation((table: string, page: number, size: number, options: { filter: string }) => {
    if (table === "users") {
      // 模拟用户表的返回顺序与传入顺序相反，且有一个用户已注销。
      const ids = [...options.filter.matchAll(/id="(u\d+)"/g)].map((match) => match[1]);
      return { items: ids.reverse().filter((id) => id !== "u1").map((id) => ({ id, name: `用户${id}` })) };
    }
    return { perPage: size, items: directory.slice((page - 1) * size, page * size) };
  });
});

describe("目录与限量查询分开", () => {
  it("原 listRows 仍只查首批，目录在排序相同时能读到第 201 条", async () => {
    expect(await listRows("kits")).toHaveLength(200);
    expect(db.read).toHaveBeenCalledTimes(1);
    expect((await getKits()).at(-1)?.id).toBe("r200");
    expect(db.read).toHaveBeenCalledWith("kits", 2, 200, expect.objectContaining({ sort: "created,id" }));
    expect((await listKitsAdmin()).at(-1)?.id).toBe("r200");
    expect(db.read).toHaveBeenCalledWith("kits", 2, 200, expect.objectContaining({ sort: "name,id", skipTotal: true }));
    expect((await listBuildModelsAdmin()).at(-1)?.id).toBe("r200");
    expect(db.read).toHaveBeenCalledWith("build_models", 2, 200, expect.objectContaining({ sort: "modelId,id" }));
  });

  it("跨页重叠按实际行标识去重，保留相同业务字段的不同记录", async () => {
    db.read.mockResolvedValueOnce({ items: directory.slice(0, 200) })
      .mockResolvedValueOnce({ items: directory.slice(199) });
    expect(await listAllRows("kits", "", "name,id")).toEqual(directory);
    expect(db.read.mock.calls[1][3].sort).toBe("name,id");
  });

  it("后续页读取失败或切号时，后台不展示部分目录", async () => {
    db.read.mockResolvedValueOnce({ items: directory.slice(0, 200) }).mockRejectedValueOnce(new Error("断网"));
    await expect(getKits()).rejects.toThrow("断网");
    expect(await getKits()).toHaveLength(201);
    db.read.mockResolvedValueOnce({ items: directory.slice(0, 200) }).mockRejectedValueOnce(new Error("断网"));
    await expect(listKitsAdmin()).rejects.toThrow("断网");
    db.read.mockImplementationOnce(() => {
      db.owner = "changed";
      return { items: [] };
    });
    await expect(listBuildModelsAdmin()).rejects.toThrow("登录状态已变化");
  });
});

describe("批量关联用户", () => {
  it("改件管理按 25 人分批只查姓名，保留已注销作者的作品", async () => {
    const parts = await listModPartsAdmin();
    expect(parts).toHaveLength(201);
    expect(parts[1].authorName).toBeUndefined();
    expect(parts[200]).toMatchObject({ id: "r200", authorName: "用户u200" });
    const requests = db.read.mock.calls.filter(([name]) => name === "users");
    expect(requests).toHaveLength(9);
    for (const [, , , options] of requests) {
      expect(options.fields).toBe("id,name");
      expect(options.filter.split(" || ").length).toBeLessThanOrEqual(25);
    }
  });

  it("关注顺序取自关系表，跳过已注销账号，用户表返回乱序也不影响第 201 条", async () => {
    const users = await getFollowUsers("me", "following");
    expect(users.map((u) => u.id)).toEqual(directory.map((r) => r.targetId).filter((id) => id !== "u1"));
    expect(db.read).toHaveBeenCalledWith("follows", 2, 200, expect.objectContaining({
      filter: 'ownerId="me"', sort: "-created,id",
    }));
  });

  it("忽略空和重复标识，按需补充投影的 id，空输入不发请求", async () => {
    expect(await listRowsByIds("users", [""])).toEqual([]);
    expect(db.read).not.toHaveBeenCalled();
    const users = await listRowsByIds("users", ["u5", "", "u3", "u5"], "name");
    expect(users.map((row) => row.id)).toEqual(["u5", "u3"]);
    expect(db.read.mock.calls[0][3]).toMatchObject({ filter: '(id="u5" || id="u3")', fields: "id,name" });
  });

  it("第二批失败时工具抛错，作者覆盖保持原快照，关注查询维持空数组回退", async () => {
    const notes = directory.slice(0, 26);
    const failSecondBatch = () => db.read.mockResolvedValueOnce({ items: [{ id: "u0", name: "新名" }] })
      .mockRejectedValueOnce(new Error("断网"));
    failSecondBatch();
    await expect(listRowsByIds("users", notes.map((row) => row.authorId))).rejects.toThrow("断网");
    failSecondBatch();
    expect(await overlayAuthors(notes)).toBe(notes);
    db.read.mockResolvedValueOnce({ items: notes });
    failSecondBatch();
    expect(await getFollowUsers("me", "following")).toEqual([]);
  });
});
