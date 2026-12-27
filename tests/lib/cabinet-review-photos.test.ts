import { expect, it, vi } from "vitest";
import { saveOwnedModel } from "@/lib/api/cabinet";
import type { OwnedModel } from "@/lib/types";

const { update, local } = vi.hoisted(() => ({ update: vi.fn(), local: new Map() }));
const record = { id: "record", ownerId: "owner", legacyId: "model" };
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => "owner",
  pb: () => ({ collection: () => ({ update, getList: async () => ({
    items: [{ ...record, updated: update.mock.calls.length ? "v2" : "v1" }],
  }) }) }),
  pbPublic: () => ({ files: { getURL: (_row: unknown, name: string) => "/api/files/" + name } }),
}));
vi.mock("@/lib/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api/core")>(),
  remoteBoot: async () => true,
  currentOwnerId: () => "owner",
  serializeOwnedModel: () => ({}),
}));
vi.mock("@/lib/utils", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/utils")>(),
  storageGet: (key: string, fallback: unknown) => local.get(key) ?? fallback,
  storageSet: (key: string, value: unknown) => !!local.set(key, value),
}));

it("公开藏品仅编辑文字重新送审，封面和三张照片各档立即切换本人读取，副本同步", async () => {
  const photo = ["a.webp", "b.webp", "c.webp"];
  const item = {
    id: "model", baseUpdated: "v1", ownerId: "owner", isPublic: true, modelName: "新名称",
    cover: { photo: photo[1], url: "old" }, photos: photo.map(filename => ({ filename, url: "old" })),
  } as OwnedModel;
  update.mockResolvedValue({ ...record, photo, isPublic: true, reviewKey: "wait_test", updated: "v2" });
  const saved = await saveOwnedModel(item, null);
  expect(saved.reviewKey).toBe("wait_test");
  expect(saved.baseUpdated).toBe("v2");
  expect(saved.cover.url).toBe("/api/files/b.webp#lemo-review");
  expect(saved.photos).toEqual(photo.map(filename => {
    const url = "/api/files/" + filename + "#lemo-review";
    return { filename, url, urlLg: url, urlFull: url };
  }));
  expect([...local.values()]).toContainEqual([saved]);
  update.mockResolvedValue({ ...record, photo, isPublic: true, reviewKey: "", updated: "v3" });
  const cleared = await saveOwnedModel(saved, null);
  expect(cleared.cover.url).toBe("/api/files/b.webp");
  expect(cleared.photos?.every(p => !p.url.includes("#"))).toBe(true);
});
