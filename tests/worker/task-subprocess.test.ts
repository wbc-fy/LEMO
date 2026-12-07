/**
 * R-16 跟进：单任务子进程隔离（先红后绿）
 *
 * 上一轮 `withTimeout` 只是 `Promise.race`：同步死循环/解码中卡住时事件循环不转，
 * timer 根本不会触发，任务靠心跳永久占着租约（LESSONS 已如实登记为剩余风险）。
 * 本轮把「单件加工」搬进 `child_process.fork` 的独立子进程：
 *   ① 父进程 setTimeout 到点 `child.kill("SIGKILL")`（Windows = TerminateProcess）；
 *   ② 父进程**等 `exit` 事件确认子进程已退出**后才 reject → 才会 `pb.fail` → 下一轮才 claim；
 *   ③ 子进程崩溃/非零退出码 = 该任务失败，后续任务照常；
 *   ④ 临时文件（输入/输出）由父进程在 finally 里整目录删除，超时被杀也一样删。
 *
 * 断言方式：pb 桩与 runTaskInChild 的 onEvent 往同一个有序数组里追加事件，
 * 直接比较 `child-exit:hang-A` / `fail:hang-A` / `claim:ok-B` 的下标顺序。
 * 用真实 fork（不是假 EventEmitter），因为「SIGKILL 真能杀掉同步死循环」正是要证明的事。
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { mainLoop } from "../../worker/index.mjs";
import { runTaskInChild } from "../../worker/task-runner.mjs";
import { MB, job, makeGlb, stubPb } from "./helpers";

const FIXTURE_CHILD = fileURLToPath(new URL("./fixtures/task-child-fixture.mjs", import.meta.url));

/* 超时预算要留足 fork 启动时间：全量套件会并行起 ~90 个 vitest worker，
   冷启动一个 node 子进程可能到 1–2s（本机实测），预算压太紧会把「正常子进程」
   误判成超时（红测的判定对象是 hang 件的同步死循环，不是 fork 速度）。 */
const HANG_TIMEOUT_MS = 4000;
/** 崩溃用例不需要短超时：子进程主动 exit(3)，预算只是防真挂死的上界 */
const CRASH_TIMEOUT_MS = 12000;

function transportFor(glb: Uint8Array) {
  const puts: Array<{ key: string; bytes: Uint8Array }> = [];
  return {
    name: "stub",
    puts,
    head: async () => ({ size: glb.length }),
    get: async () => glb,
    put: async (key: string, bytes: Uint8Array) => {
      puts.push({ key, bytes });
      return key;
    },
  };
}

function orderedPb(queue: ReturnType<typeof job>[], order: string[]) {
  const pb = stubPb(queue as any);
  const claim = pb.claimNext.bind(pb);
  pb.claimNext = async () => {
    const next = await claim();
    if (next) order.push(`claim:${next.id}`);
    return next;
  };
  const fail = pb.fail.bind(pb);
  pb.fail = async (id: string, message: string) => {
    order.push(`fail:${id}`);
    return fail(id, message);
  };
  const succeed = pb.succeed.bind(pb);
  pb.succeed = async (id: string, patch: unknown) => {
    order.push(`succeed:${id}`);
    return succeed(id, patch);
  };
  return pb;
}

const loopArgs = (
  pb: any,
  transport: any,
  order: string[],
  childPath: string,
  taskTimeoutMs: number,
  childDirs: string[] = []
) => ({
  pb,
  transport,
  executor: "child" as const,
  childPath,
  limits: {
    taskTimeoutMs,
    maxGlbBytes: MB,
    maxTriangles: 1_000_000,
    maxMeshes: 10_000,
    maxVertices: 6_000_000,
    maxPrimitives: 50_000,
    maxNodes: 100_000,
    maxAccessorElements: 60_000_000,
    maxTextureBytes: 512 * MB,
    maxTextureSide: 8192,
    maxStlTriangles: 1_500_000,
  },
  onEvent: (e: any) => {
    if (e?.ev === "task-child-start" && typeof e.dir === "string") childDirs.push(e.dir);
    if (e?.ev === "task-child-exit") order.push(`child-exit:${e.jobId}`);
    if (e?.ev === "task-child-kill") order.push(`child-kill:${e.jobId}`);
  },
  idleMs: 0,
  maxIdlePasses: 1,
  sweepEveryMs: 3600_000,
  reclaimEveryMs: 3600_000,
  orphansEveryMs: 3600_000,
});

describe("R-16 跟进① 真实子进程：超时强杀并等 exit 后才领取下一任务", () => {
  it("任务 A 同步死循环 → A 被杀 + pb.fail；B 的 claim 严格发生在 A 的 exit 之后", async () => {
    const glb = makeGlb({ meshes: 1, trianglesPerPrimitive: 1 });
    const order: string[] = [];
    const pb = orderedPb(
      [
        job("hang-A", { leaseToken: "lt-A", inputKey: "mod-parts/owner_A/A.glb" }),
        job("ok-B", { leaseToken: "lt-B", inputKey: "mod-parts/owner_B/B.glb" }),
      ] as any,
      order
    );
    const transport = transportFor(glb);
    const childDirs: string[] = [];

    const done = await mainLoop(loopArgs(pb, transport, order, FIXTURE_CHILD, HANG_TIMEOUT_MS, childDirs));

    expect(done).toBe(2); // 两件都走完（A 失败、B 成功），没有把整批带走
    const exitA = order.indexOf("child-exit:hang-A");
    const failA = order.indexOf("fail:hang-A");
    const claimB = order.indexOf("claim:ok-B");
    expect(exitA).toBeGreaterThanOrEqual(0);
    // 核心顺序断言：先确认子进程退出，再回写失败，再领取下一任务
    expect(failA).toBeGreaterThan(exitA);
    expect(claimB).toBeGreaterThan(exitA);
    expect(claimB).toBeGreaterThan(failA);
    // 真的下达了 SIGKILL（不是只 race 掉 Promise）
    expect(order).toContain("child-kill:hang-A");
    // 失败原因走既有 pb.fail，文案点明超时
    const failMsg = String(pb.calls.find((c) => c.fn === "fail" && c.id === "hang-A")?.patch || "");
    expect(failMsg).toMatch(/超时/);
    // A 不得写产物；B 按版本化产物键成功落库
    expect(transport.puts).toHaveLength(1);
    expect(transport.puts[0].key).toContain("B.processed.v1");
    expect(order).toContain("succeed:ok-B");
    // 临时目录清理：超时被杀的那件也必须删干净（父进程 finally 整目录 rm）
    expect(childDirs.length).toBeGreaterThanOrEqual(2);
    for (const dir of childDirs) expect(existsSync(dir), `临时目录未清理：${dir}`).toBe(false);
  }, 30000);

  it("子进程非零退出 → 该任务失败（不判超时），后续任务照常成功", async () => {
    const glb = makeGlb({ meshes: 1, trianglesPerPrimitive: 1 });
    const order: string[] = [];
    const pb = orderedPb(
      [
        job("crash-C", { leaseToken: "lt-C", inputKey: "mod-parts/owner_C/C.glb" }),
        job("ok-D", { leaseToken: "lt-D", inputKey: "mod-parts/owner_D/D.glb" }),
      ] as any,
      order
    );
    const transport = transportFor(glb);

    const done = await mainLoop(loopArgs(pb, transport, order, FIXTURE_CHILD, CRASH_TIMEOUT_MS));

    expect(done).toBe(2);
    const failMsg = String(pb.calls.find((c) => c.fn === "fail" && c.id === "crash-C")?.patch || "");
    expect(failMsg).toMatch(/子进程|退出/);
    expect(failMsg).not.toMatch(/超时/);
    expect(order).toContain("succeed:ok-D");
    expect(transport.puts).toHaveLength(1);
    // 崩溃也确认了 exit（下一轮才 claim）
    const exitC = order.indexOf("child-exit:crash-C");
    const claimD = order.indexOf("claim:ok-D");
    expect(exitC).toBeGreaterThanOrEqual(0);
    expect(claimD).toBeGreaterThan(exitC);
  }, 30000);
});

describe("R-16 跟进② 真实加工子进程跑通真实 GLB（fork 的参数/产物路径/IPC 回报）", () => {
  it("worker/task-child.mjs 在独立进程里完成 gltf-transform 加工并回传统计", async () => {
    const glb = new Uint8Array(readFileSync(fileURLToPath(new URL("../../public/models/lm01/parts.glb", import.meta.url))));
    const res = await runTaskInChild({
      jobId: "real-1",
      inputBytes: glb,
      limits: {
        maxGlbBytes: 32 * MB,
        maxTriangles: 3_000_000,
        maxMeshes: 20_000,
        maxVertices: 6_000_000,
        maxPrimitives: 50_000,
        maxNodes: 100_000,
        maxAccessorElements: 60_000_000,
        maxTextureBytes: 512 * MB,
        maxTextureSide: 8192,
        maxStlTriangles: 1_500_000,
      },
      timeoutMs: 120_000,
    });
    expect(res.bytes.length).toBeGreaterThan(0);
    expect(res.bytes.length).toBeLessThan(glb.length); // draco 压缩后必须更小
    expect(res.stats.meshes).toBe(234); // 加工不许丢件（与 e2e-local 同口径）
    expect(res.stats.pieces).toBeGreaterThan(0);
    expect(res.complexity.triangles).toBeGreaterThan(0);
  }, 120000);
});
