import { expect, it, vi } from "vitest";
import { flushCabinet } from "@/features/cabinet/offline/sync";
import { tryAdd } from "@/features/cabinet/offline/upload";
import type { Pending } from "@/features/cabinet/offline/store";

const f = vi.hoisted(() => ({
  owner: "a", rows: [] as Pending[], transfer: vi.fn(async () => true), ack: vi.fn(async () => {}),
  tags: vi.fn(async () => true), add: vi.fn(async item => item), confirm: vi.fn(async () => true),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true }));
vi.mock("@/lib/api/core", () => ({ remoteBoot: async () => true }));
vi.mock("@/lib/api/cabinet", () => ({ addOwnedModel: f.add, syncOwnedModTags:f.tags }));
vi.mock("@/lib/nativeCabinet", () => ({ cabinetBridge: () => ({}) }));
vi.mock("@/features/cabinet/offline/native", () => ({ nativeTransfer: f.transfer, acknowledgeNative: f.ack }));
vi.mock("@/features/cabinet/offline/store", () => ({
  account: () => f.owner, pendingRows: async () => f.rows, confirmJob: f.confirm,
  clearMarkerIfEmpty: async () => {}, canSync: () => true, mock: false, pendingKey: () => "queue",
}));

it("未映射的改件在直传和原生桥前保留，换号重试无成功回执，普通任务照常", async () => {
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  vi.stubGlobal("navigator", { onLine: true });
  try {
    const job = { item:{ id:"one",ownerId:"a" }, files:Array.from({length:9}, (_,i) => new Blob([String(i)])),
      coverIndex:7, modNote:"原文", parts:["part"] } as unknown as Pending;
    const original = [...job.files];
    f.rows = [job];
    await expect(tryAdd({ ...job, files:[] })).resolves.toBeUndefined();
    await flushCabinet();
    f.owner = "b";
    await flushCabinet(true);
    f.owner = "a";
    await flushCabinet(true);
    expect(dispatchEvent.mock.calls.map(([event]) => event.detail.state)).toEqual(["conflict","conflict"]);
    expect(job).toMatchObject({coverIndex:7,modNote:"原文",parts:["part"]});
    expect(job.files).toHaveLength(9);
    job.files.forEach((file,i) => expect(file).toBe(original[i]));
    for (const spy of [f.transfer,f.ack,f.add,f.confirm]) expect(spy).not.toHaveBeenCalled();
    f.rows = [{ ...job, parts:[], modNote:"" }];
    await flushCabinet(true);
    for (const spy of [f.transfer,f.ack,f.add,f.confirm]) expect(spy).toHaveBeenCalledTimes(1);
    const ref = "part:abcdefghijklmno";
    f.rows = [{...job,parts:[ref]}];
    f.tags.mockResolvedValueOnce(false);
    await flushCabinet(true);
    expect(f.ack).toHaveBeenCalledTimes(1);
    expect(f.confirm).toHaveBeenCalledTimes(1);
    await flushCabinet(true);
    expect(f.tags).toHaveBeenLastCalledWith("one",[ref],"原文","a");
    expect(f.ack).toHaveBeenCalledTimes(2);
    expect(f.confirm).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});
