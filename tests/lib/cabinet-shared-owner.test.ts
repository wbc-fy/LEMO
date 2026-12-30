import { beforeEach, describe, expect, it, vi } from "vitest";
import { ownerRows, addTag } from "@/lib/api/cabinet/repository";
import { siteRow } from "@/lib/api/cabinet/identity";
import { getModPartInstances, syncOwnedModTags } from "@/lib/api/cabinet/modTags";
import { upload } from "@/features/cabinet/offline/upload";
import type { Pending } from "@/features/cabinet/offline/store";

const f = vi.hoisted(() => ({
  shared: true, site: "hk", full: vi.fn(), guest: vi.fn(), create: vi.fn(), remove: vi.fn(),
  boot: vi.fn(), tags: vi.fn(), preview: vi.fn(), save: vi.fn(), replay: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ get sharedAccount() { return f.shared; } }));
vi.mock("@/lib/pocketbase", () => {
  const client = () => ({
    authStore: { record: { handle: "cn-user" } },
    collection: () => ({ getFullList: f.full, create: f.create, delete: f.remove }),
  });
  return {
    sessionUserId: () => f.site, sessionHandle: () => "hk-user",
    toolOwner: () => "cn", toolUserId: () => "cn", toolPb: client, pb: client,
    toolPublic: () => ({ collection: () => ({ getFullList: f.guest }) }),
  };
});
vi.mock("@/lib/api/core", () => ({ q: JSON.stringify, rk: () => "req", remoteBoot: f.boot }));
vi.mock("@/lib/api/core/records", () => ({ listAllRows: f.tags, listPreview: f.preview }));
vi.mock("@/lib/api/core/owner-record", () => ({
  ownerRecord: async () => ({ id: "model" }), checkOwner: vi.fn(),
}));
vi.mock("@/lib/config", () => ({ apiConfig: { backend: "pocketbase" } }));
vi.mock("@/lib/api/cabinet", () => ({ addOwnedModel: f.save, syncOwnedModTags: f.replay }));
vi.mock("@/features/cabinet/offline/store", () => ({ canSync: () => true, mock: false }));
vi.mock("@/lib/nativeCabinet", () => ({ cabinetBridge: () => undefined }));

beforeEach(() => {
  vi.clearAllMocks();
  f.shared = true;
  f.site = "hk";
  f.boot.mockResolvedValue(true);
  f.full.mockResolvedValue([{ ownerId: "cn", ownerHandle: "cn-user" }]);
  f.guest.mockResolvedValue([]);
  f.tags.mockResolvedValue([{ id: "old", modPartId: "cn-part" }]);
});

describe("共享展柜的收藏集归属", () => {
  it.each(["hk-user", "cn-user"])("本人 %s 按国内 ID 查询，页面使用站点身份", async handle => {
    const rows = await ownerRows("collection_sets", handle);
    expect(f.full).toHaveBeenCalledWith(expect.objectContaining({ filter: 'ownerId="cn"' }));
    expect(siteRow(rows[0])).toMatchObject({ ownerId: "hk", ownerHandle: handle });
  });

  it("访客查询不借本人身份", async () => {
    await ownerRows("collection_sets", "visitor");
    expect(f.guest).toHaveBeenCalledWith(expect.objectContaining({ filter: 'ownerHandle="visitor"' }));
    expect(f.full).not.toHaveBeenCalled();
  });

  it("拒绝错误归属和切号前的迟到响应", async () => {
    f.full.mockResolvedValueOnce([{ ownerId: "other" }]);
    await expect(ownerRows("collection_sets", "hk-user")).rejects.toThrow();
    const pending = ownerRows("collection_sets", "hk-user");
    f.site = "other";
    await expect(pending).rejects.toThrow();
  });
});

describe("改件目录隔离", () => {
  it("未映射 ID 不进入国内查询、对账和写入", async () => {
    expect(await syncOwnedModTags("m", ["hk-part"], "note")).toBe(false);
    expect(await getModPartInstances("hk-part")).toEqual([]);
    expect(() => addTag("hk", "model", { modPartId: "hk-part" })).toThrow();
    for (const call of [f.boot, f.tags, f.preview, f.remove, f.create]) expect(call).not.toHaveBeenCalled();
  });

  it("允许单独编辑文字，保留已有国内关联", async () => {
    expect(await syncOwnedModTags("m", [], "note")).toBe(true);
    expect(f.remove).not.toHaveBeenCalled();
    expect(f.create).toHaveBeenCalledWith({ ownedModelId: "model", note: "note" });
  });

  it("队列重试保留未映射任务，纯文字任务仍可上传", async () => {
    const job: Pending = {
      item: { ownerId: "hk", id: "m" } as Pending["item"], files: [], coverIndex: 0,
      parts: ["hk-part"], modNote: "note",
    };
    await expect(upload(job)).rejects.toMatchObject({ status: 409 });
    expect(job.parts).toEqual(["hk-part"]);
    expect(f.save).not.toHaveBeenCalled();
    expect(f.replay).not.toHaveBeenCalled();
    f.save.mockResolvedValue(job.item);
    f.replay.mockResolvedValue(true);
    await expect(upload({ ...job, parts: [] })).resolves.toEqual(job.item);
    expect(f.replay).toHaveBeenCalledWith("m", [], "note", "hk");
  });

  it("本人明确解除国际关联并换成国内改件，创建失败不能丢失旧关联", async () => {
    f.shared = false;
    const id = "abcdefghijklmn1";
    const old = "hidden:" + id;
    f.tags.mockResolvedValue([{id,siteRef:"part:hidden"}]);
    f.create.mockRejectedValueOnce(Error());
    expect(await syncOwnedModTags("m", ["new"], "", "hk", [old])).toBe(false);
    expect(f.remove).not.toHaveBeenCalled();
    expect(await syncOwnedModTags("m", ["new"], "", "hk", [old])).toBe(true);
    expect(f.create).toHaveBeenCalledWith({ownedModelId:"model",modPartId:"new"});
    expect(f.remove).toHaveBeenCalledWith(id,{query:{unlink:id}});
  });

  it("非共享站点仍可替换结构化标签", async () => {
    f.shared = false;
    expect(await syncOwnedModTags("m", ["new"], "")).toBe(true);
    expect(f.remove).toHaveBeenCalledWith("old");
    expect(f.create).toHaveBeenCalledWith({ ownedModelId: "model", modPartId: "new" });
  });
});
