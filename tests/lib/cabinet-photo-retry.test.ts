import { beforeEach, expect, it, vi } from "vitest";
import { kitChangeForEdit } from "@lemo/cabinet/links";
import { saveOwnedModel } from "@/lib/api/cabinet/commands";
import type { OwnedModel } from "@/lib/types";

const api = vi.hoisted(() => ({ read: vi.fn(), album: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true, serializeOwnedModel: () => ({}) }));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true }));
vi.mock("@/lib/api/core/owner-record", () => ({
  CabinetConflict: class extends Error {}, checkOwner: vi.fn(), checkVersion: vi.fn(),
  ownerRecord: async () => ({ id: "model" }),
}));
vi.mock("@/lib/api/cabinet/modTags", () => ({
  listModTagsByRow: api.read,
}));
vi.mock("@/lib/api/kits/catalog", () => ({
  siteKitBatch: async (ids: string[]) => ids.map(id => ({ id })),
}));
vi.mock("@/lib/api/cabinet/photos", () => ({ editAlbum: api.album }));
vi.mock("@/lib/api/cabinet/repository", () => ({ checkReceipt: vi.fn(), updateRecord: api.update }));
vi.mock("@/lib/api/cabinet/local", () => ({ patchLocalModel: (item: OwnedModel) => item }));
vi.mock("@/lib/api/cabinet/mapper", () => ({ savedModel: (item: OwnedModel) => item }));

const a = { id: "first", modPartId: "kit:sitefixture0001", note: "" };
const b = { id: "second", modPartId: "kit:sitefixture0002", note: "" };
const c = { id: "third", modPartId: "kit:sitefixture0003", note: "" };
const item = { id: "local", ownerId: "me", baseUpdated: "v1" } as OwnedModel;
const edit = { add: [], keep: [], remove: ["old.jpg"] };
const change = kitChangeForEdit([a], "", [b.modPartId]);

beforeEach(() => {
  vi.resetAllMocks();
  api.update.mockResolvedValue({ id: "model", updated: "v2" });
});

it.each([b, c])("A 换 B 后照片失败，重试或再选 $id 均以确认的 B 行为基线", async target => {
  const confirmed = vi.fn();
  api.read.mockResolvedValueOnce([b, { id: "other", modPartId: "part:sitefixture0001" }]);
  api.album.mockRejectedValueOnce(Error("offline"));
  await expect(saveOwnedModel(item, edit, null, false, confirmed, change)).rejects.toThrow("照片");
  expect(confirmed).toHaveBeenCalledWith("v2", undefined, [b]);
  const [baseUpdated, , links] = confirmed.mock.calls[0];
  api.read.mockResolvedValueOnce([target]);
  api.album.mockResolvedValueOnce({ receipt: {}, cover: {} });
  await saveOwnedModel({ ...item, baseUpdated }, edit, null, false, confirmed,
    kitChangeForEdit(links, "", [target.modPartId], true));
  expect(api.update).toHaveBeenLastCalledWith("owned_models", "model", { kitChange: {
    expected: [b.id], keep: target === b ? b.id : "", next: target === b ? "" : c.modPartId,
  } }, "v2");
});

it.each([[], [c], [b, c], null].map(rows => ({ rows })))("无法核实新关联时不推进本机版本 $rows", async ({ rows }) => {
  const confirmed = vi.fn();
  if (rows) api.read.mockResolvedValueOnce(rows);
  else api.read.mockRejectedValueOnce(Error("offline"));
  await expect(saveOwnedModel(item, edit, null, false, confirmed, change)).rejects.toThrow("刷新");
  expect(confirmed).not.toHaveBeenCalled();
  expect(api.album).not.toHaveBeenCalled();
});

it("重试遇到别人删除后重建的同款型号，也不可接管新行", async () => {
  const confirmed = vi.fn();
  api.read.mockResolvedValueOnce([{ ...b, id: "another" }]);
  await expect(saveOwnedModel(item, edit, null, false, confirmed,
    kitChangeForEdit([b], "", [b.modPartId], true))).rejects.toThrow("刷新");
  expect(confirmed).not.toHaveBeenCalled();
  expect(api.album).not.toHaveBeenCalled();
});

it("改回共享型号后照片失败，重试仍校验未被重新绑定", async () => {
  const confirmed = vi.fn();
  api.read.mockResolvedValueOnce([]);
  api.album.mockRejectedValueOnce(Error("offline"));
  await expect(saveOwnedModel({ ...item, kitId: "common" }, edit, null, false, confirmed,
    kitChangeForEdit([a], "common", []))).rejects.toThrow("照片");
  expect(confirmed).toHaveBeenCalledWith("v2", undefined, []);
  expect(kitChangeForEdit([], "common", [], true)).toEqual({ expected: [], next: "", keep: "" });
});
