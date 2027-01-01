import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mergeSessions, recentSessions } from "@lemo/assembly/sessions";
import { getFavoriteModelIds, toggleFavoriteModel } from "@/features/build/favorites";
import { openPartColors, usePartColors } from "@/features/build/partColors";
import { grantVirtualCollectible, loadAllSessions, loadBuildSession, saveBuildSession } from "@/lib/api/build";
import { upsertSession } from "@/lib/api/core/session";
import { buildConfig, storageKeys } from "@/lib/config";
import type { BuildSessionState, VirtualCollectible } from "@/lib/types";

const sdk = vi.hoisted(() => ({
  owner: "alice" as string | null, paired: false, online: false,
  find: vi.fn(), create: vi.fn(), update: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({
  get sharedAccount() { return sdk.paired; },
  collectionSide: () => "tools",
}));
vi.mock("@/lib/pocketbase", () => {
  const client = () => ({ collection: () => ({
    getFirstListItem: sdk.find, update: sdk.update, create: sdk.create,
    getList: async () => ({ items: [] }),
  }) });
  return {
    pb: client, toolPb: client, toolOwner: (id: string) => "tool-" + id,
    sessionUserId: () => sdk.owner, isServer: () => false,
    ensureSession: async () => sdk.owner, remoteAvailable: async () => sdk.online,
  };
});
vi.mock("@/lib/api/core/interaction-sync", () => ({ observeInteractionSession: async () => {} }));

const store = new Map<string, string>();
const progress: BuildSessionState = { modelId: "kit", stepIndex: 7, mode: "quick", speed: 1, updatedAt: "today" };
const prize: VirtualCollectible = {
  id: "a", ownerId: "alice", modelId: "kit", modelName: "Kit", mode: "quick",
  completedAt: "today", cover: { gradient: ["#aaa", "#bbb"] }, achievementIds: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  store.set("lemo.migrated.v1", "true");
  Object.assign(sdk, { owner: "alice", paired: false, online: false });
  vi.stubGlobal("window", { dispatchEvent: vi.fn(), localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  } });
});
afterEach(() => vi.unstubAllGlobals());

it("不接管旧设备存档，切号后进度、星标、配色和方案独立", () => {
  const old = new Map([
    [buildConfig.sessionStoragePrefix + "kit", JSON.stringify(progress)],
    [buildConfig.indexStorageKey, JSON.stringify([progress])],
    [storageKeys.buildFavorites, '["old"]'],
    [storageKeys.buildPartColors, '{"kit":{"armor":"#111"}}'],
    [storageKeys.buildColorSchemes, '{"kit":[{"name":"old"}]}'],
  ]);
  old.forEach((v, k) => store.set(k, v));
  expect(loadBuildSession("kit")).toBeNull();
  expect(loadAllSessions()).toEqual([]);
  expect(getFavoriteModelIds()).toEqual([]);
  saveBuildSession(progress);
  toggleFavoriteModel("kit");
  const close = openPartColors("kit");
  const colors = usePartColors.getState;
  expect(colors().colorById).toEqual({});
  expect(colors().schemes).toEqual([]);
  colors().setColor("armor", "#abc");
  colors().saveScheme("A");
  sdk.owner = "bob";
  colors().setColor("armor", "#bad");
  close();
  const closeBob = openPartColors("kit");
  expect(colors().colorById).toEqual({});
  expect(colors().schemes).toEqual([]);
  closeBob();
  expect(getFavoriteModelIds()).toEqual([]);
  saveBuildSession(progress, "alice");
  expect(loadAllSessions()).toEqual([]);
  saveBuildSession({ ...progress, stepIndex: 2 });
  expect(loadBuildSession("kit")?.stepIndex).toBe(2);
  sdk.owner = null;
  expect(loadBuildSession("kit")).toBeNull();
  sdk.owner = "alice";
  expect(loadAllSessions()).toEqual([progress]);
  expect(loadBuildSession("kit")).toEqual(progress);
  expect(getFavoriteModelIds()).toEqual(["kit"]);
  const finish = openPartColors("kit");
  expect(colors().colorById).toEqual({ armor: "#abc" });
  expect(colors().schemes.map(s => s.name)).toEqual(["A"]);
  finish();
  old.forEach((v, k) => expect(store.get(k)).toBe(v));
});

it("同款同模式只在本人展柜内去重，拒收旧账号奖励", async () => {
  expect(await grantVirtualCollectible(prize)).toBe(true);
  sdk.owner = "bob";
  expect(await grantVirtualCollectible(prize)).toBe(false);
  for (const id of ["b", "c"]) expect(await grantVirtualCollectible({ ...prize, ownerId: "bob", id })).toBe(true);
  expect(JSON.parse(store.get(storageKeys.virtualCollectibles)!).map((v: VirtualCollectible) => v.id)).toEqual(["b", "a"]);
});

it("启动后旧页保存的进度和奖励不能写入新账号", async () => {
  sdk.online = true;
  sdk.owner = "first";
  saveBuildSession(progress);
  const result = grantVirtualCollectible({ ...prize, ownerId: "first" });
  sdk.owner = "next";
  expect(await result).toBe(false);
  expect(sdk.find).not.toHaveBeenCalled();
  expect(sdk.create).not.toHaveBeenCalled();
  expect(loadAllSessions()).toEqual([]);
  sdk.owner = "first";
  expect(loadAllSessions()).toEqual([progress]);
});

it.each([false, true])("进度及奖励查重时切号不能继续写，双站=%s", async paired => {
  sdk.paired = paired;
  sdk.online = true;
  const switchOwner = async () => { sdk.owner = "bob"; return null; };
  sdk.find.mockImplementationOnce(switchOwner);
  await upsertSession(progress, "alice");
  expect(sdk.find).toHaveBeenCalledOnce();
  sdk.owner = "alice";
  sdk.find.mockImplementationOnce(switchOwner);
  expect(await grantVirtualCollectible(prize)).toBe(false);
  expect(sdk.find).toHaveBeenCalledTimes(2);
  expect(sdk.create).not.toHaveBeenCalled();
  expect(sdk.update).not.toHaveBeenCalled();
  sdk.find.mockResolvedValueOnce(null);
  await upsertSession(progress, "bob");
  expect(sdk.create).toHaveBeenCalledWith(expect.objectContaining({ ownerId: paired ? "tool-bob" : "bob" }));
});

it("最近 20 条索引去重，已有独立文件不被云端覆盖", () => {
  const local = Array.from({ length: 20 }, (_, i) => ({ modelId: String(i) }));
  expect(recentSessions(local, local[19])).toEqual([local[19], ...local.slice(0, 19)]);
  const merged = mergeSessions(local, [...local, progress, progress, { modelId: "other" }], id => id === "other");
  expect(merged.index).toEqual(local);
  expect(merged.fresh).toEqual([progress]);
});
