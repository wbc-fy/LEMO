// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { cabinetOwner, siteRow } from "@/lib/api/cabinet/identity";
import { createRecord, checkReceipt, modelPage, removeRemoteModel } from "@/lib/api/cabinet/repository";
import { ownerRecord } from "@/lib/api/core/owner-record";
import { writeJournal } from "@/lib/api/cabinet/journal";
import { uploadAlbum } from "@/lib/api/cabinet/albums";
import { commitDirect } from "@/lib/cabinetPhotos";

const state = vi.hoisted(() => ({
  site: "siteA", owner: "toolsA", member: vi.fn(), guest: vi.fn(), create: vi.fn(), send: vi.fn(),
  remove: vi.fn(), wrong: vi.fn(() => { throw Error("站点客户端不可访问展柜"); }),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true, collectionSide: () => "tools" }));
vi.mock("@/lib/edition/business", () => ({ businessApi: (path: string) => "https://tools.invalid" + path }));
vi.mock("@/lib/pocketbase", () => ({
  pb: state.wrong, pbPublic: state.wrong,
  sessionUserId: () => state.site, persistedUserId: () => state.site,
  toolOwner: () => state.owner, toolUserId: () => state.owner, toolToken: () => "tool-ticket",
  toolPublic: () => ({ collection: () => ({ getList: state.guest }) }),
  toolPb: () => ({ collection: () => ({ getList: state.member, create: state.create, delete: state.remove }), send: state.send }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  state.site = "siteA";
  state.owner = "toolsA";
});
it("本人查重、创建、回执使用工具归属，界面保留站点归属", async () => {
  const row = { id: "row", legacyId: "item", updated: "v1", ownerId: "toolsA" };
  state.member.mockResolvedValue({ items: [row] });
  expect(await ownerRecord("owned_models", "siteA", "item")).toEqual(row);
  expect(state.member.mock.calls[0][2].filter).toContain('ownerId="toolsA"');
  await createRecord("owned_models", { ownerId: "siteA" });
  expect(state.create).toHaveBeenCalledWith({ ownerId: "toolsA" });
  checkReceipt({ id: "item", ownerId: "siteA" }, row);
  expect(siteRow(row).ownerId).toBe("siteA");
  expect(() => checkReceipt({ id: "item", ownerId: "siteA" }, { ...row, ownerId: "siteA" })).toThrow();
  expect(() => cabinetOwner("siteB")).toThrow();
  expect(state.wrong).not.toHaveBeenCalled();
});
it("他人展柜按指定编号匿名读取，不借用本人权限", async () => {
  state.guest.mockResolvedValue({ items: [] });
  await modelPage("siteB", 1, 10, {}, false);
  expect(state.guest.mock.calls[0][2].filter).toContain('ownerId="siteB"');
  expect(siteRow({ ownerId: "other" }).ownerId).toBe("other");
  expect(state.member).not.toHaveBeenCalled();
  expect(() => modelPage("toolsA", 1, 10, {}, false)).toThrow();
  expect(() => siteRow({ ownerId: "siteA" })).toThrow();
  expect(() => createRecord("owned_models", { ownerId: "siteB" })).toThrow();
});
it("查重期间切号不删除旧记录，日志换号后拒收回执", async () => {
  state.member.mockImplementation(async () => { state.site = "siteB"; return { items: [{ id: "row" }] }; });
  await expect(removeRemoteModel("item", "siteA")).rejects.toThrow();
  expect(state.remove).not.toHaveBeenCalled();
  state.site = "siteA";
  state.send.mockImplementation(async () => { state.owner = "toolsB"; return { owner: "toolsA", version: 2 }; });
  await expect(writeJournal("siteA", 1, {})).rejects.toThrow();
  expect(state.send.mock.calls[0][1].body.owner).toBe("toolsA");
});
it("离线图集使用工具归属，照片确认不携带站点令牌", async () => {
  const data = new FormData();
  await uploadAlbum({ owner: "siteA", model: "row", id: "job", published: false, files: [], title: "模型" }, data);
  expect(data.get("ownerId")).toBe("toolsA");
  const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", send);
  try {
    await expect(commitDirect("owned_models", "row", { add: [], remove: [], keep: [] })).rejects.toThrow();
    expect(send.mock.calls[0]).toMatchObject(["https://tools.invalid/api/cabinet/photos", {
      headers: { Authorization: "tool-ticket" }, credentials: "omit", redirect: "error",
    }]);
  } finally { vi.unstubAllGlobals(); }
});

it("换号后拒绝尚在读取的本人展柜页", async () => {
  state.member.mockImplementation(async () => {
    state.site = "siteB";
    state.owner = "toolsB";
    return { items: [{ ownerId: "toolsA" }] };
  });
  await expect(modelPage("siteA", 1, 10, {}, false)).rejects.toThrow();
});
