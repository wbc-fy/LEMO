// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  addOrQueue, enqueue, flushCabinet, pendingRows, readSnapshot, syncEvent,
  type CabinetSyncDetail, type Pending,
} from "@/features/cabinet/offline";
import type { OwnedModel } from "@/lib/types";

const api = vi.hoisted(() => ({
  owner: "alice", session: "alice", native: false, bridge: vi.fn(), save: vi.fn(), tags: vi.fn(),
  records: new Map<string, unknown>(), abortWrite: false,
}));
vi.mock("@/lib/config", () => ({ apiConfig: { backend: "pocketbase", pbUrl: "http://127.0.0.1/" } }));
vi.mock("@/lib/pocketbase", () => ({
  persistedUserId: () => api.owner, sessionUserId: () => api.session, persistedToken: () => "test",
}));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true, serializeOwnedModel: vi.fn() }));
vi.mock("@/lib/api/cabinet", () => ({ addOwnedModel: api.save, syncOwnedModTags: api.tags }));
vi.mock("@/lib/nativeCabinet", () => ({ cabinetBridge: () => api.native ? api.bridge : undefined }));

// 每个事务独立读写一份记录，读回调可追加请求。中止时不提交任何写入。
vi.mock("@/features/cabinet/offline/db", () => ({
  async transaction(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest) {
    const rows = new Map(api.records);
    const range = (prefix: string) => [...rows.keys()].filter(key => key.startsWith(prefix));
    const reads: { result: unknown; onsuccess?: () => void }[] = [];
    const result = run({
      get(key: string) {
        const req = { result: rows.get(key) };
        reads.push(req);
        return req;
      },
      getAll: (prefix: string) => ({ result: range(prefix).map(key => rows.get(key)) }),
      count: (prefix: string) => ({ result: range(prefix).length }),
      add(value: unknown, key: string) {
        if (rows.has(key)) throw new DOMException("重复键", "ConstraintError");
        rows.set(key, value);
        return { result: key };
      },
      put(value: unknown, key: string) { rows.set(key, value); return { result: key }; },
      delete(key: string) { rows.delete(key); },
    } as unknown as IDBObjectStore);
    for (const req of reads) req.onsuccess?.();
    if (mode === "readwrite") {
      if (api.abortWrite) throw Error("事务中断");
      api.records = rows;
    }
    return result.result;
  },
}));

const job = (ownerId = "alice"): Pending => ({
  item: { id: "same", ownerId, modelName: "原稿", cover: {} } as OwnedModel,
  files: [], coverIndex: 0, parts: [], modNote: "",
});
const key = "queue:user:alice:same";
const marker = "lemo.cabinet.outbox";
const snapshot = { models: [], virtual: [], sets: [], stage: [] };
const events: CabinetSyncDetail[] = [];
const record = (e: Event) => events.push((e as CustomEvent<CabinetSyncDetail>).detail);
function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { open, wait };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IDBKeyRange", { bound: (start: string) => start });
  vi.stubGlobal("navigator", { onLine: true });
  api.owner = api.session = "alice";
  api.native = api.abortWrite = false;
  api.records.clear();
  events.length = 0;
  api.save.mockImplementation(async (item: OwnedModel) => ({ ...item, baseUpdated: "v2" }));
  api.tags.mockResolvedValue(true);
  window.addEventListener(syncEvent, record);
});
afterEach(() => {
  window.removeEventListener(syncEvent, record);
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([408, 503])("临时故障 %i 落盘后才报告待传，确认后同时更新快照并出队", async status => {
  api.save.mockRejectedValueOnce({ status });
  api.records.set("snapshot:user:alice", snapshot);
  expect((await addOrQueue(job())).queued).toBe(true);
  expect(api.records.get(key)).toMatchObject({ queueId: expect.any(String) });
  expect(localStorage.getItem(marker)).toBe("1");
  await flushCabinet();
  expect(events.map(e => e.state)).toEqual(["pending", "syncing", "synced"]);
  expect((await readSnapshot("alice"))?.models).toEqual([{ ...job().item, baseUpdated: "v2" }]);
  expect(await pendingRows("alice")).toEqual([]);
  expect(localStorage.getItem(marker)).toBeNull();
});

it.each([403, 409, 429])("明确拒绝 %i 时不进入自动补传队列", async status => {
  api.save.mockRejectedValueOnce({ status });
  await expect(addOrQueue(job())).rejects.toMatchObject({ status });
  expect(await pendingRows("alice")).toEqual([]);
  expect(events).toEqual([]);
});

it("旧任务允许重放，快照事务中止时不丢照片、不确认原生任务", async () => {
  api.native = true;
  api.bridge.mockResolvedValue({ state: "done" });
  const old = { ...job(), files: [new File(["image"], "a.jpg")], parts: ["part"] };
  api.records.set(key, old);
  api.records.set("snapshot:user:alice", snapshot);
  api.abortWrite = true;
  await flushCabinet();
  expect(api.records.get(key)).toEqual(old);
  expect(await readSnapshot("alice")).toEqual(snapshot);
  expect(events.at(-1)).toMatchObject({ state: "failed", failed: true });
  expect(api.bridge.mock.calls.map(([op]) => op)).toEqual(["status"]);
  api.abortWrite = false;
  await flushCabinet(true);
  expect(api.tags).toHaveBeenCalledWith("same", ["part"], "", "alice");
  expect(api.bridge.mock.calls.map(([op]) => op)).toEqual(["status", "retry", "ack"]);
  expect(await pendingRows("alice")).toEqual([]);
  expect(events.at(-1)).toMatchObject({ state: "synced", saved: { baseUpdated: "v2" } });
});

it("旧回执不删除同一账号同号的新任务，也不覆盖新快照", async () => {
  await enqueue(job());
  const [old] = await pendingRows("alice");
  api.records.set("snapshot:user:alice", snapshot);
  api.save.mockImplementationOnce(async () => {
    // 另一页已确认旧任务并复用了编号。
    api.records.delete(key);
    await enqueue({ ...job(), modNote: "另一页刚刚保存" });
    return old.item;
  });
  await flushCabinet();
  const [current] = await pendingRows("alice");
  expect(current.queueId).not.toBe(old.queueId);
  expect(current.modNote).toBe("另一页刚刚保存");
  expect(await readSnapshot("alice")).toEqual(snapshot);
  expect(events.some(e => e.state === "synced")).toBe(false);
});

it("同编号仍在补传时拒绝替换，下一轮也不能把旧照片当成新稿的回执", async () => {
  const old = { ...job(), files: [new File(["first"], "a.jpg")] };
  await enqueue(old);
  const started = gate(), release = gate();
  api.save.mockImplementationOnce(async () => { started.open(); await release.wait; return old.item; });
  const first = flushCabinet();
  await started.wait;
  const replacement = { ...job(), files: [new File(["second"], "a.jpg")] };
  replacement.item.note = "修改后的备注";
  try {
    await expect(enqueue(replacement)).rejects.toMatchObject({ status: 409 });
    expect((await pendingRows("alice"))[0].files[0]).toBe(old.files[0]);
  } finally {
    release.open();
    await first;
  }
  await flushCabinet();
  expect(api.save).toHaveBeenCalledTimes(1);
  expect(events.map(e => e.state)).toEqual(["pending", "syncing", "synced"]);
});

it("原生轮询遇到同一轮的另一件长上传，完成后仍会复查并确认", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  api.native = true;
  api.bridge.mockResolvedValueOnce({ state: "queued" }).mockResolvedValue({ state: "done" });
  api.records.set(key, { ...job(), files: [new File(["image"], "a.jpg")] });
  const second = job();
  second.item.id = "second";
  api.records.set("queue:user:alice:second", second);
  const started = gate(), release = gate();
  api.save.mockImplementationOnce(async () => { started.open(); await release.wait; return second.item; });
  const first = flushCabinet();
  await started.wait;
  await vi.advanceTimersByTimeAsync(2500);
  expect(api.bridge).toHaveBeenCalledTimes(1);
  release.open();
  await first;
  await vi.advanceTimersByTimeAsync(0);
  expect(api.bridge.mock.calls.map(([op]) => op)).toEqual(["status", "status", "ack"]);
  expect(await pendingRows("alice")).toEqual([]);
});

it("不同账号独立同步，切号后旧上传结果不出队、不广播，标记仍保留", async () => {
  const started = gate(), release = gate();
  await enqueue(job());
  api.records.set("queue:user:bob:same", job("bob"));
  api.save.mockImplementationOnce(async () => { started.open(); await release.wait; return job().item; });
  const first = flushCabinet();
  await started.wait;
  api.owner = api.session = "bob";
  await flushCabinet();
  release.open();
  await first;
  expect(await pendingRows("alice")).toHaveLength(1);
  expect(await pendingRows("bob")).toEqual([]);
  expect(events.filter(e => e.state === "synced").map(e => e.owner)).toEqual(["bob"]);
  expect(localStorage.getItem(marker)).toBe("1");
});

it("标签确认时持久身份或会话已变动，保留旧账号的待办", async () => {
  api.records.set(key, { ...job(), modNote: "待传" });
  api.tags.mockImplementationOnce(async () => { api.owner = "bob"; return true; });
  await flushCabinet();
  expect(api.records.has(key)).toBe(true);
  api.owner = "alice";
  api.tags.mockImplementationOnce(async () => { api.session = "bob"; return true; });
  await flushCabinet();
  expect(api.records.has(key)).toBe(true);
  expect(events.some(e => e.state === "synced")).toBe(false);
});

it("自动触发复用同一轮，手动重试排在冲突之后", async () => {
  const started = gate(), release = gate();
  api.records.set(key, job());
  api.save.mockImplementationOnce(async () => {
    started.open();
    await release.wait;
    throw Object.assign(Error("编号冲突"), { status: 409 });
  });
  const first = flushCabinet();
  await started.wait;
  expect(flushCabinet()).toBe(first);
  const retry = flushCabinet(true);
  expect(api.save).toHaveBeenCalledTimes(1);
  release.open();
  await Promise.all([first, retry]);
  expect(events.map(e => e.state)).toEqual(["syncing", "conflict", "syncing", "synced"]);
  expect(api.save).toHaveBeenCalledTimes(2);
  expect(api.records.has(key)).toBe(false);
});
