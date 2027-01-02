import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mergeSessions, nextVersion, recentSessions, sessionKeys } from "@lemo/assembly/sessions";
import { getFavoriteModelIds, toggleFavoriteModel } from "@/features/build/favorites";
import { openPartColors, usePartColors } from "@/features/build/partColors";
import { grantVirtualCollectible, loadAllSessions, loadBuildSession, readBuildConflicts, readBuildConflict, restoreBuildConflict, saveBuildSession } from "@/lib/api/build";
import { remoteBoot, upsertSession } from "@/lib/api/core/session";
import { buildConfig, storageKeys } from "@/lib/config";
import type { BuildSessionState, VirtualCollectible } from "@/lib/types";

const sdk = vi.hoisted(() => ({
  owner: "alice" as string | null, paired: false, online: false,
  list: vi.fn(), find: vi.fn(), create: vi.fn(), update: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({
  get sharedAccount() { return sdk.paired; },
  collectionSide: () => "tools",
}));
vi.mock("@/lib/pocketbase", () => {
  const client = () => ({ collection: () => ({
    getFirstListItem: sdk.find, update: sdk.update, create: sdk.create,
    getList: sdk.list,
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
  vi.resetAllMocks();
  sdk.list.mockResolvedValue({ items: [] });
  store.clear();
  store.set("lemo.migrated.v1", "true");
  Object.assign(sdk, { owner: "alice", paired: false, online: false });
  vi.stubGlobal("window", { dispatchEvent: vi.fn(), addEventListener: vi.fn(), localStorage: {
    removeItem: (key: string) => store.delete(key),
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

const older = { ...progress, updatedAt: "2027-01-01T12:00:00.000Z" };
const newer = { ...older, stepIndex: 9, updatedAt: "2027-01-02T12:00:00.000Z" };
const reset = { ...older, stepIndex: 0, updatedAt: "2027-01-03T12:00:00.000Z" };

it("同型号以修改版本为准，允许主动清零，独立存档和待同步编辑不回退", () => {
  expect(mergeSessions([older], [newer], () => older).index).toEqual([newer]);
  expect(mergeSessions([newer], [reset], () => newer).index).toEqual([reset]);
  expect(mergeSessions([], [newer], () => reset).fresh).toEqual([]);
  expect(mergeSessions([older], [newer], () => older, new Set(["kit"])).fresh).toEqual([]);
  expect(nextVersion({ modelId: "kit", updatedAt: "2099-01-01T00:00:00.000Z" })).toBe("2099-01-01T00:00:00.001Z");
});

it.each([false, true])("当前账号新档替换旧档，不产生回写，双站=%s", async paired => {
  sdk.owner = "pull" + paired;
  sdk.online = true;
  sdk.paired = paired;
  const keys = sessionKeys(sdk.owner, buildConfig);
  store.set(keys.index, JSON.stringify([older]));
  store.set(keys.file("kit"), JSON.stringify(older));
  sdk.list.mockResolvedValueOnce({ items: [{ ...newer, id: "remote" }] });
  await remoteBoot(true);
  await vi.waitFor(() => expect(loadBuildSession("kit")).toMatchObject(newer));
  expect(loadAllSessions()).toMatchObject([newer]);
  expect(sdk.update).not.toHaveBeenCalled();
  expect(sdk.create).not.toHaveBeenCalled();
});

it("断网保存跨重启重试，遇到已更新的远端不重新覆盖", async () => {
  sdk.owner = "conflict";
  const keys = sessionKeys(sdk.owner, buildConfig);
  saveBuildSession(older);
  await remoteBoot(true);
  expect(store.get(keys.pending)).toBe('["kit"]');
  sdk.online = true;
  sdk.find.mockResolvedValueOnce({ ...newer, id: "remote" });
  await remoteBoot(true);
  await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
  expect(loadBuildSession("kit")).toMatchObject(newer);
  expect(JSON.parse(store.get(keys.file("kit") + ":conflict")!)).toEqual(older);
  expect(sdk.update).not.toHaveBeenCalled();
});

it("首个写请求未完成时连续修改只补最新进度，重置也能同步", async () => {
  sdk.owner = "sequence";
  sdk.online = true;
  const keys = sessionKeys(sdk.owner, buildConfig);
  const first = Promise.withResolvers<void>();
  sdk.find.mockResolvedValue({ ...older, id: "row" });
  sdk.update.mockReturnValueOnce(first.promise);
  saveBuildSession(newer);
  await vi.waitFor(() => expect(sdk.update).toHaveBeenCalledOnce());
  saveBuildSession({ ...newer, updatedAt: "2027-01-02T16:00:00.000Z", stepIndex: 10 });
  saveBuildSession(reset);
  expect(sdk.update).toHaveBeenCalledOnce();
  first.resolve();
  await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
  expect(sdk.update.mock.calls.map(([, row]) => row.stepIndex)).toEqual([9, 0]);
});

it("服务器阻止两个设备并发查重后较旧进度迟到，允许新版本重置", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync } = await import("node:fs");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE build_sessions(updatedAt, stepIndex, speed, mode, layout, stepOrder, completedAt, skippedStepIds)");
    const script = readFileSync("backend/pb_migrations/1800016000_build_session_order.js", "utf8");
    const app = { db: () => ({ newQuery: (sql: string) => ({ execute: () => db.exec(sql) }) }) };
    new Function("migrate", script)((up: (app: unknown) => void) => up(app));
    db.prepare("INSERT INTO build_sessions(updatedAt, stepIndex) VALUES (?,?)").run(newer.updatedAt, 9);
    const write = db.prepare("UPDATE build_sessions SET stepIndex = ?, updatedAt = ?");
    expect(() => write.run(2, older.updatedAt)).toThrow("存档已变化");
    expect(() => write.run(2, newer.updatedAt)).toThrow("存档已变化");
    write.run(0, reset.updatedAt);
    expect(db.prepare("SELECT stepIndex FROM build_sessions").get()).toMatchObject({ stepIndex: 0 });
  } finally {
    db.close();
  }
});

it("恢复联网补传当前账号的离线档，查询失败时不当成还没有记录", async () => {
  sdk.owner = "offline";
  const keys = sessionKeys(sdk.owner, buildConfig);
  saveBuildSession(reset);
  await remoteBoot(true);
  expect(store.get(keys.pending)).toBe('["kit"]');
  sdk.online = true;
  sdk.find.mockRejectedValueOnce(new Error("查询失败"));
  const onOnline = vi.mocked(window.addEventListener).mock.calls.find(([key]) => key === "online")?.[1] as () => void;
  onOnline();
  await vi.waitFor(() => expect(sdk.find).toHaveBeenCalledOnce());
  expect(sdk.create).not.toHaveBeenCalled();
  expect(store.get(keys.pending)).toBe('["kit"]');
  sdk.find.mockResolvedValueOnce({ ...newer, id: "row" });
  onOnline();
  await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
  expect(sdk.update).toHaveBeenCalledWith("row", expect.objectContaining(reset));
});

it("同版本同内容仅确认丢失的回执，兼容缺省布局和空值", async () => {
  sdk.owner = "ack";
  const keys = sessionKeys(sdk.owner, buildConfig);
  saveBuildSession(newer);
  await remoteBoot(true);
  sdk.online = true;
  sdk.find.mockResolvedValue({ ...newer, id: "row", layout: "linear", completedAt: "", stepOrder: [] });
  await remoteBoot(true);
  await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
  expect(store.has(keys.file("kit") + ":conflict")).toBe(false);
  expect(sdk.update).not.toHaveBeenCalled();
});

it.each([{ stepIndex: 0 }, { layout: "byPart", stepOrder: ["b", "a"] }])(
  "两设备从未来版本同时离线编辑，切号及重启保留同版本不同内容 %j", async changes => {
    const owner = "offline-" + Object.keys(changes)[0];
    sdk.owner = owner;
    sdk.paired = true;
    const keys = sessionKeys(owner, buildConfig);
    const local = { ...newer, updatedAt: nextVersion({ ...newer, updatedAt: "2099-01-01T00:00:00.000Z" }) };
    const remote = { ...local, id: "row", ...changes };
    saveBuildSession(local);
    await remoteBoot(true);
    sdk.online = true;
    sdk.list.mockResolvedValue({ items: [remote] });
    sdk.find.mockResolvedValue(remote);
    await remoteBoot(true);
    await vi.waitFor(() => expect(store.has(keys.file("kit") + ":conflict")).toBe(true));
    expect(loadBuildSession("kit")).toEqual(local);
    expect(store.get(keys.pending)).toBe('["kit"]');
    sdk.owner = "other";
    expect(loadBuildSession("kit")).toBeNull();
    expect(store.has(sessionKeys(sdk.owner, buildConfig).pending)).toBe(false);
    sdk.owner = owner;
    vi.resetModules();
    const restarted = await import("@/lib/api/core/session");
    await restarted.remoteBoot(true);
    await vi.waitFor(() => expect(sdk.find).toHaveBeenCalledTimes(2));
    expect(loadBuildSession("kit")).toEqual(local);
    expect(JSON.parse(store.get(keys.file("kit") + ":conflict")!)).toEqual(local);
    expect(store.get(keys.pending)).toBe('["kit"]');
    expect(sdk.update).not.toHaveBeenCalled();
    expect(sdk.create).not.toHaveBeenCalled();
    const edited = { ...local, stepIndex: 3, updatedAt: nextVersion(local) };
    saveBuildSession(edited);
    await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
    expect(sdk.update).toHaveBeenCalledWith("row", expect.objectContaining({ ...edited, ownerId: "tool-" + owner }));
  },
);

it("仅本人可恢复冲突副本，新版本越过未来时钟且离线重启会补传", async () => {
  sdk.owner = "repair";
  const keys = sessionKeys(sdk.owner, buildConfig);
  const key = keys.file("kit");
  const active = { ...newer, updatedAt: "2099-02-10T12:00:00.000Z" };
  store.set(key, JSON.stringify(active));
  store.set(key + ":conflict", JSON.stringify(older));
  const preview = readBuildConflict("repair", "kit", 10)!;
  expect(preview.copy).toEqual(older);
  sdk.owner = "other";
  expect(readBuildConflict("repair", "kit", 10)).toBeNull();
  expect(() => restoreBuildConflict(preview, steps)).toThrow("账号或存档已变化");
  sdk.owner = "repair";
  store.set(key, JSON.stringify(newer));
  expect(() => restoreBuildConflict(preview, steps)).toThrow("账号或存档已变化");
  store.set(key, JSON.stringify(active));
  store.set(key + ":conflict", JSON.stringify(reset));
  expect(() => restoreBuildConflict(preview, steps)).toThrow("账号或存档已变化");
  store.set(key + ":conflict", JSON.stringify(older));
  restoreBuildConflict(preview, steps);
  const restored = { ...older, updatedAt: nextVersion(active) };
  expect(loadBuildSession("kit")).toEqual(restored);
  expect(loadAllSessions()).toEqual([restored]);
  expect(store.has(key + ":conflict")).toBe(false);
  expect(store.get(keys.pending)).toBe('["kit"]');
  await remoteBoot(true);
  vi.resetModules();
  const restarted = await import("@/lib/api/core/session");
  sdk.online = true;
  sdk.list.mockResolvedValue({ items: [active] });
  sdk.find.mockResolvedValue({ ...active, id: "row" });
  await restarted.remoteBoot(true);
  await vi.waitFor(() => expect(store.get(keys.pending)).toBe("[]"));
  expect(sdk.update).toHaveBeenCalledWith("row", expect.objectContaining({ ...restored, ownerId: "repair" }));
});

it("待同步清单写入失败不得消耗冲突副本或覆盖活动档", () => {
  const keys = sessionKeys("alice", buildConfig);
  store.set(keys.file("kit"), JSON.stringify(newer));
  store.set(keys.file("kit") + ":conflict", JSON.stringify(older));
  const preview = readBuildConflict("alice", "kit", 10)!;
  window.localStorage.setItem = (key, value) => {
    if (key === keys.pending) throw Error("full");
    store.set(key, value);
  };
  expect(() => restoreBuildConflict(preview, steps)).toThrow("待同步");
  expect(readBuildConflict("alice", "kit", 10)).toEqual(preview);
});

const steps = Array.from({length:10},(_,i)=>({id:String(i)}));

it.each([["0","0"],["1","old"]])("旧模型包的部位排列不能覆盖当前存档 %s %s", (a,b) => {
  const key = sessionKeys("alice", buildConfig).file("kit");
  const copy = {...older,layout:"byPart",stepOrder:[a,b,...steps.slice(2).map(step=>step.id)]};
  store.set(key,JSON.stringify(newer));
  store.set(key+":conflict",JSON.stringify(copy));
  const preview = readBuildConflict("alice","kit",steps.length)!;
  expect(() => restoreBuildConflict(preview,steps)).toThrow("不兼容");
  expect(readBuildConflict("alice","kit",steps.length)).toEqual(preview);
});

it("当前模型包内的合法部位重排可以恢复", () => {
  const key = sessionKeys("alice", buildConfig).file("kit");
  const copy = {...older,layout:"byPart",stepOrder:steps.map(step=>step.id).reverse()};
  store.set(key,JSON.stringify(newer));
  store.set(key+":conflict",JSON.stringify(copy));
  restoreBuildConflict(readBuildConflict("alice","kit",steps.length)!,steps);
  expect(loadBuildSession("kit")).toMatchObject({layout:"byPart",stepOrder:copy.stepOrder});
  expect(store.has(key+":conflict")).toBe(false);
});

it("连续冲突和重试保留旧版副本，重启后只恢复选中项", async () => {
  const key = sessionKeys("alice", buildConfig).file("kit");
  store.set(key + ":conflict", JSON.stringify(older));
  const other = { ...newer, stepIndex: 2 };
  sdk.find.mockResolvedValue({ ...reset, id: "row" });
  for (const state of [newer, newer, other]) {
    store.set(key, JSON.stringify(state));
    await upsertSession(state, "alice");
  }
  vi.resetModules();
  const build = await import("@/lib/api/build");
  const copies = () => build.readBuildConflicts("alice", "kit", 10);
  expect(copies().map(row => row.copy.stepIndex)).toEqual([2, 9, 7]);
  const selected = copies()[1];
  sdk.owner = "bob";
  expect(copies()).toEqual([]);
  expect(() => build.restoreBuildConflict(selected, steps)).toThrow("账号或存档已变化");
  sdk.owner = "alice";
  build.restoreBuildConflict(selected, steps);
  expect(build.loadBuildSession("kit")?.stepIndex).toBe(9);
  expect(copies().map(row => row.copy.stepIndex)).toEqual([2, 7]);
  expect(() => build.restoreBuildConflict(selected, steps)).toThrow("账号或存档已变化");
});

it("冲突历史无法写入时保留活动档、旧副本和待同步标记", async () => {
  const keys = sessionKeys("alice", buildConfig);
  const key = keys.file("kit");
  store.set(key + ":conflict", JSON.stringify(older));
  store.set(key, JSON.stringify(newer));
  store.set(keys.pending, '["kit"]');
  sdk.find.mockResolvedValue({ ...reset, id: "row" });
  window.localStorage.setItem = (name, value) => {
    if (name === key + ":conflict") throw Error("quota");
    store.set(name, value);
  };
  await upsertSession(newer, "alice");
  expect(loadBuildSession("kit")).toEqual(newer);
  expect(readBuildConflicts("alice", "kit", 10).map(row => row.copy)).toEqual([older]);
  expect(store.get(keys.pending)).toBe('["kit"]');
});
