/**
 * worker 主循环的两条闸门（M1 审查 A2 / B3）——离线可断言，不需要真 PB 也不需要桶
 *
 * A2 体积闸门：签发侧只校验客户端**自报**的 size，而预签名 PUT 限制不了对象实际大小
 *   （V1 签名串不含 Content-Length，x-oss-content-length-range 只对 PostObject 有效），
 *   所以桶里可能躺着远超 32MB 的对象。判定必须发生在 **head 之后、get 之前**：
 *   等字节进了内存再判，超限件已经把工作集顶上去了，靠 mem_limit OOM 杀掉不是闸门是事故。
 *   ⇒ 断言物是"`get` 根本没被调用"，不是"最后失败了"。
 *
 * B3 idle 复位：mainLoop 的 maxIdlePasses 是"连续几轮没活干"，干成一件必须清零。
 *   不清零的话，任何有界自检都会在"跑了 N 件、其间累计空轮 N 次"时提前退出，
 *   把正常路径测成失败（守护进程传 Infinity 所以线上看不出来——正是最坏的那种缺陷）。
 *
 * 用 stub 而不是真链路：两条闸门都在 processGlb **之前**触发，所以 io 给个空壳即可，
 * 不必拖进 gltf-transform 与 4.35MB 真件（那是 e2e-local.mjs 的活）。
 */
import { describe, expect, it, vi } from "vitest";

import { mainLoop, runOnce } from "../../worker/index.mjs";

const MB = 1024 * 1024;
const CAP = 32 * MB; // 与 index.mjs 的 MAX_INPUT_BYTES 同值（那边是常量，这里独立写死以便漂移时红）

function stubPb(claimQueue: Array<unknown>) {
  const calls: Array<{ fn: string; id?: string; patch?: unknown }> = [];
  return {
    calls,
    workerId: "test-worker",
    leaseMs: 60000,
    async reclaimStale() {
      calls.push({ fn: "reclaimStale" });
      return { reclaimed: 0, failed: 0 };
    },
    async heartbeat() { return true; },
    async expiredReservations() { return []; },
    async listStaleJobs() {
      calls.push({ fn: "listStaleJobs" });
      return [];
    },
    async assetReferenced() {
      return true;
    },
    async claimNext() {
      calls.push({ fn: "claimNext" });
      return claimQueue.length ? claimQueue.shift() : null;
    },
    async setStage(id: string, stage: string) {
      calls.push({ fn: "setStage", id, patch: stage });
    },
    async succeed(id: string, patch: unknown) {
      calls.push({ fn: "succeed", id, patch });
      return true;
    },
    async assertLease() { return true; },
    async fail(id: string, message: string) {
      calls.push({ fn: "fail", id, patch: message });
      return { retry: false, lost: false };
    },
  };
}

const job = (id: string) => ({ id, partId: "part_" + id, inputKey: "mod-parts/u/a.glb", attempts: 0 });

describe("A2：体积闸门在取字节之前", () => {
  it("head 报超限 → 直接 failed，且 get 一次都没被调用（没把字节读进内存）", async () => {
    const get = vi.fn();
    const transport = {
      name: "stub",
      head: async () => ({ size: CAP + 1 }),
      get,
      put: vi.fn(),
    };
    const pb = stubPb([job("big")]);
    const r = await runOnce({ pb, transport, io: {} });
    expect(r?.ok).toBe(false);
    expect(get).not.toHaveBeenCalled();
    const failed = pb.calls.find((c) => c.fn === "fail");
    expect(String(failed?.patch)).toContain("超上限");
    expect(String(failed?.patch)).toContain("未占内存");
  });

  it("head 说没超、真字节却超了 → 兜底那一道仍然拦住", async () => {
    const transport = {
      name: "stub",
      head: async () => ({ size: 1 * MB }),
      get: async () => new Uint8Array(CAP + 1),
      put: vi.fn(),
    };
    const pb = stubPb([job("lie")]);
    const r = await runOnce({ pb, transport, io: {} });
    expect(r?.ok).toBe(false);
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).toContain("超上限");
  });

  it("恰好等于上限不算超（闸门是 > 不是 >=，32MB 整的件必须能过）", async () => {
    // 过了体积闸门就会走到 processGlb，空壳 io 会抛错——断言错误**不是**超限即可
    const transport = {
      name: "stub",
      head: async () => ({ size: CAP }),
      get: async () => new Uint8Array(8),
      put: vi.fn(),
    };
    const pb = stubPb([job("edge")]);
    const r = await runOnce({ pb, transport, io: {} });
    expect(r?.ok).toBe(false);
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).not.toContain("超上限");
  });
});

describe("B3：mainLoop 的 idle 计数随成功复位", () => {
  it("job / 空轮 / job / 空轮 / 空轮 —— 两件都要跑到（不复位会在第二件之前退出）", async () => {
    const pb = stubPb([job("a"), null, job("b"), null, null, null]);
    const transport = {
      name: "stub",
      // head 抛错让每件都快速失败：runOnce 仍返回真值对象 ⇒ 计入 done 并复位 idle，
      // 且不必拖进 gltf-transform
      head: async () => {
        throw new Error("stub: 不下载");
      },
      get: vi.fn(),
      put: vi.fn(),
    };
    const done = await mainLoop({ pb, transport, io: {}, idleMs: 0, maxIdlePasses: 2 });
    expect(done).toBe(2);
    expect(pb.calls.filter((c) => c.fn === "claimNext")).toHaveLength(5);
  });

  it("一直没活干 → 按 maxIdlePasses 退出，不空转", async () => {
    const pb = stubPb([]);
    const transport = { name: "stub", head: vi.fn(), get: vi.fn(), put: vi.fn() };
    const done = await mainLoop({ pb, transport, io: {}, idleMs: 0, maxIdlePasses: 3 });
    expect(done).toBe(0);
    expect(pb.calls.filter((c) => c.fn === "claimNext")).toHaveLength(3);
  });
});

describe("STL 不加工直播原始件（2026-11-15 批）", () => {
  it.each([CAP + 1, 0, NaN])("STL 无有效且合规的对象大小时任务失败 (%s)", async (size) => {
    const pb = stubPb([{ ...job("stl"), inputKey: "mod-parts/u/a.stl" }]);
    const r = await runOnce({ pb, transport: { head: async () => ({ size }) }, io: {} });
    expect(r?.ok).toBe(false);
    expect(pb.calls.some(c => c.fn === "fail")).toBe(true);
  });
  it(".stl 键 → succeed(stage=skipped) 结案：get 一次不调、setStage(download) 不进", async () => {
    const get = vi.fn();
    const transport = {
      name: "stub",
      head: async () => ({ size: 2 * MB, etag:"a".repeat(32) }),
      get,
      put: vi.fn(),
    };
    const pb = stubPb([{ id: "stl1", partId: "part_stl1", inputKey: "mod-parts/u/a.stl", attempts: 0 }]);
    const r = await runOnce({ pb, transport, io: {} });
    expect(r).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    expect(pb.calls.some((c) => c.fn === "setStage")).toBe(false);
    const ok = pb.calls.find((c) => c.fn === "succeed");
    const patch = ok?.patch as { stage?: string; originalBytes?: number; outputKey?: string; pieces?: number };
    expect(patch).toMatchObject({sourceTag:"a".repeat(32)});
    expect(patch?.stage).toBe("skipped");
    expect(patch?.originalBytes).toBe(2 * MB);
    expect(patch?.outputKey).toBe("");
    // 11-16 分件数：STL 单 solid = 1 分件（供卡片「N 分件」）
    expect(patch?.pieces).toBe(1);
  });
});
