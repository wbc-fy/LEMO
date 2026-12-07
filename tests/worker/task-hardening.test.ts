/**
 * R-16 Worker 单任务可靠性四条负向回归（先红后绿）
 *
 * 背景：2026-12-06 P2 第三批给 upload_jobs 加了 leaseToken/leaseUntil/retryBase，
 * 领取/续租/结算/回收都已原子化，但**单件加工本身没有上限**：
 *   ① 一个"卡住不返回"的 Promise（OSS GET 半开、draco wasm 死等）会让 runOnce 永远
 *      不返回；心跳每 20s 续一次租约 → 这条任务永远占着 running，回收路径也碰不到它；
 *   ② 体积闸只看 32MB 字节数，不看三角面/网格数——draco 压缩件可以 5MB 装下几千万面，
 *      解码时直接吃爆 512MB 的 mem_limit（OOM 杀进程 = 整批中断，不是单件失败）；
 *   ③ runOnce 的 catch 里 `await pb.fail(...)` 没有兜底：失败回写本身再抛错时
 *      runOnce 直接 reject，mainLoop 没有隔离，一个坏任务的收尾故障会带走整批；
 *   ④ mainLoop 启动时 `await pb.reclaimStale()` 裸调用：进程崩溃后重启撞上 PB 瞬时
 *      不可用 → worker 启动失败退出，过期租约没人回收，队列停摆。
 *
 * 本文件用 stub 而不是真 PB/真桶：四条闸都在 processGlb 之前或之外触发，
 * 不必拖进 gltf-transform 与 4.35MB 真件（真链路见 tests/pocketbase/community.integration.mjs）。
 *
 * ⚠ 红测证明：本文件先于修复提交，修复前 4 组全部失败（超时用例直接被 vitest 判 5s 超时）。
 */
import { describe, expect, it, vi } from "vitest";

import { mainLoop, runOnce } from "../../worker/index.mjs";
import { resolveWorkerLimits } from "../../worker/limits.mjs";

const MB = 1024 * 1024;

/* ---------------- GLB 夹具：只写头部 + JSON chunk，够解析器数面/数网格 ---------------- */

/** 造一个结构合法的最小 GLB（无 BIN chunk）；meshes 里每个 primitive 的三角面数固定 */
function makeGlb({ meshes = 1, primitivesPerMesh = 1, trianglesPerPrimitive = 1, mode = 4 } = {}): Uint8Array {
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: Array.from({ length: meshes }, () => ({
      primitives: Array.from({ length: primitivesPerMesh }, () => ({
        attributes: { POSITION: 0 },
        indices: 1,
        mode,
      })),
    })),
    accessors: [
      { bufferView: 0, componentType: 5126, count: trianglesPerPrimitive * 3, type: "VEC3" },
      { bufferView: 1, componentType: 5125, count: trianglesPerPrimitive * 3, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: trianglesPerPrimitive * 36 },
      { buffer: 0, byteOffset: 0, byteLength: trianglesPerPrimitive * 12 },
    ],
    buffers: [{ byteLength: trianglesPerPrimitive * 36 }],
  };
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const padded = new Uint8Array(Math.ceil(enc.length / 4) * 4).fill(0x20);
  padded.set(enc);
  const total = 12 + 8 + padded.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, padded.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(padded, 20);
  return out;
}

/** 加工链 stub：真 processGlb 跑通所需的最小 doc/io（不加载 gltf-transform） */
function okIo() {
  const root = {
    getDefaultScene: () => null,
    listScenes: () => [],
    listMeshes: () => [],
    listNodes: () => [],
    listMaterials: () => [],
  };
  return {
    readBinary: async () => ({ transform: async () => {}, getRoot: () => root }),
    writeBinary: async () => new Uint8Array([1, 2, 3]),
  };
}

const job = (id: string, over: Record<string, unknown> = {}): any => ({
  id,
  partId: "part_" + id,
  ownerId: "owner_" + id,
  inputKey: `mod-parts/owner_${id}/${id}.glb`,
  attempts: 0,
  retryBase: 0,
  ...over,
});

type Call = { fn: string; id?: string; patch?: unknown; job?: unknown };

function stubPb({ jobs = [] as Array<any>, failThrowsFor = new Set<string>(), reclaimThrows = 0 } = {}) {
  const calls: Call[] = [];
  const queue = jobs.slice();
  let reclaims = 0;
  return {
    calls,
    workerId: "w-test",
    leaseMs: 60000,
    maxAttempts: 3,
    attempts: 0,
    async reclaimStale() {
      calls.push({ fn: "reclaimStale" });
      reclaims += 1;
      if (reclaims <= reclaimThrows) throw new Error("stub: PB 瞬时不可用");
      return { reclaimed: 0, failed: 0 };
    },
    async claimNext() {
      const next = queue.length ? queue.shift() : null;
      calls.push({ fn: "claimNext" });
      return next;
    },
    async heartbeat() {
      return true;
    },
    async setStage(id: string, stage: string) {
      calls.push({ fn: "setStage", id, patch: stage });
    },
    async assertLease() {
      return true;
    },
    async succeed(id: string, patch: unknown) {
      calls.push({ fn: "succeed", id, patch });
      return true;
    },
    async fail(id: string, message: string) {
      calls.push({ fn: "fail", id, patch: message });
      if (failThrowsFor.has(id)) throw new Error("stub: 失败回写也炸了");
      return { retry: false, lost: false };
    },
    async expiredReservations() {
      return [];
    },
    async listStaleJobs() {
      return [];
    },
    async assetReferenced() {
      return true;
    },
    async markStage() {},
    async setPieces() {},
  };
}

/* ============================================================
 * ① 单任务硬超时
 * ============================================================ */

describe("R-16① 单任务硬超时：卡住不返回必须判失败，不能永久占租约", () => {
  it("transport.get 永不返回 → 硬超时后 runOnce 返回失败、回写失败原因、不写产物", async () => {
    const pb = stubPb({ jobs: [job("stuck")] });
    const put = vi.fn();
    const transport = {
      name: "stub",
      head: async () => ({ size: 1024 }),
      get: () => new Promise<Uint8Array>(() => {}), // 故意永挂
      put,
    };

    const started = Date.now();
    const r = await runOnce({ pb, transport, io: okIo(), taskTimeoutMs: 150 });
    const elapsed = Date.now() - started;

    // 必须自己结束，而不是等 vitest 5s 超时
    expect(elapsed).toBeLessThan(2000);
    expect(r?.ok).toBe(false);
    const failed = pb.calls.find((c) => c.fn === "fail");
    expect(failed).toBeTruthy();
    expect(String(failed?.patch)).toContain("超时");
    expect(put).not.toHaveBeenCalled();
  });

  it("加工阶段（processGlb）永不返回 → 同样按超时失败，不结算成功", async () => {
    const pb = stubPb({ jobs: [job("hangproc")] });
    const io = {
      readBinary: () => new Promise(() => {}),
      writeBinary: async () => new Uint8Array([1]),
    };
    const transport = {
      name: "stub",
      head: async () => ({ size: 1024 }),
      get: async () => makeGlb(),
      put: vi.fn(),
    };
    const r = await runOnce({ pb, transport, io, taskTimeoutMs: 150 });
    expect(r?.ok).toBe(false);
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).toContain("超时");
    expect(pb.calls.some((c) => c.fn === "succeed")).toBe(false);
  });
});

/* ============================================================
 * ② 模型复杂度上限
 * ============================================================ */

describe("R-16② 模型复杂度上限：超面数/网格数/字节数一律拒绝，不进入解码", () => {
  it("三角面数超上限 → 明确报「三角面」错误，且 readBinary 一次都没调（未开始解码）", async () => {
    const pb = stubPb({ jobs: [job("heavy")] });
    const io = okIo();
    const readBinary = vi.fn(io.readBinary);
    const glb = makeGlb({ meshes: 1, primitivesPerMesh: 2, trianglesPerPrimitive: 2 }); // 4 面
    const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };

    const r = await runOnce({
      pb,
      transport,
      io: { ...io, readBinary },
      limits: { maxGlbBytes: MB, maxTriangles: 3, maxMeshes: 10, taskTimeoutMs: 5000 },
    });

    expect(r?.ok).toBe(false);
    const msg = String(pb.calls.find((c) => c.fn === "fail")?.patch);
    expect(msg).toContain("三角面");
    expect(msg).toContain("拒绝");
    expect(readBinary).not.toHaveBeenCalled();
  });

  it("网格数超上限 → 明确报「网格」错误", async () => {
    const pb = stubPb({ jobs: [job("manymeshes")] });
    const glb = makeGlb({ meshes: 3 });
    const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };
    const r = await runOnce({
      pb,
      transport,
      io: okIo(),
      limits: { maxGlbBytes: MB, maxTriangles: 100, maxMeshes: 2, taskTimeoutMs: 5000 },
    });
    expect(r?.ok).toBe(false);
    const msg = String(pb.calls.find((c) => c.fn === "fail")?.patch);
    expect(msg).toContain("网格");
    expect(msg).toContain("拒绝");
  });

  it("字节数超配置上限 → 报「字节」并拦在解码前", async () => {
    const pb = stubPb({ jobs: [job("bigbytes")] });
    const glb = makeGlb({ trianglesPerPrimitive: 10 });
    const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };
    const io = okIo();
    const readBinary = vi.fn(io.readBinary);
    const r = await runOnce({
      pb,
      transport,
      io: { ...io, readBinary },
      limits: { maxGlbBytes: 32, maxTriangles: 1000, maxMeshes: 10, taskTimeoutMs: 5000 },
    });
    expect(r?.ok).toBe(false);
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).toContain("字节");
    expect(readBinary).not.toHaveBeenCalled();
  });

  it("未知/损坏的 GLB 头 → fail closed 拒绝，而不是交给解码器炸内存", async () => {
    const pb = stubPb({ jobs: [job("corrupt")] });
    const junk = new Uint8Array(64).fill(0x41); // 没有 glTF magic
    const transport = { name: "stub", head: async () => ({ size: junk.length }), get: async () => junk, put: vi.fn() };
    const io = okIo();
    const readBinary = vi.fn(io.readBinary);
    const r = await runOnce({ pb, transport, io: { ...io, readBinary }, taskTimeoutMs: 5000 });
    expect(r?.ok).toBe(false);
    expect(readBinary).not.toHaveBeenCalled();
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).toMatch(/GLB|fail closed/);
  });

  it("合规 GLB 正常加工（上限不是一刀切拒件）", async () => {
    const pb = stubPb({ jobs: [job("ok")] });
    const glb = makeGlb({ meshes: 2, primitivesPerMesh: 1, trianglesPerPrimitive: 2 }); // 2 网格 4 面
    const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };
    const r = await runOnce({ pb, transport, io: okIo(), taskTimeoutMs: 5000 });
    expect(r?.ok).toBe(true);
    expect(pb.calls.some((c) => c.fn === "succeed")).toBe(true);
  });

  it("三角条带（mode=5）按保守上界计数，不能绕过面数闸门", async () => {
    const pb = stubPb({ jobs: [job("strip")] });
    const glb = makeGlb({ trianglesPerPrimitive: 2, mode: 5 }); // 6 个索引的条带
    const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };
    const io = okIo();
    const readBinary = vi.fn(io.readBinary);
    const r = await runOnce({
      pb,
      transport,
      io: { ...io, readBinary },
      limits: { maxGlbBytes: MB, maxTriangles: 3, maxMeshes: 10, taskTimeoutMs: 5000 },
    });
    expect(r?.ok).toBe(false);
    expect(String(pb.calls.find((c) => c.fn === "fail")?.patch)).toContain("三角面");
    expect(readBinary).not.toHaveBeenCalled();
  });

  it("环境变量上限对 runOnce 直接生效（不是只认默认值）", async () => {
    vi.stubEnv("LEMO_WORKER_MAX_TRIANGLES", "3");
    try {
      const pb = stubPb({ jobs: [job("envtriangle")] });
      const glb = makeGlb({ trianglesPerPrimitive: 2 }); // 2 面
      const transport = { name: "stub", head: async () => ({ size: glb.length }), get: async () => glb, put: vi.fn() };
      const r = await runOnce({ pb, transport, io: okIo(), taskTimeoutMs: 5000 });
      expect(r?.ok).toBe(true); // 2 面 ≤ 3，正常件不受影响
      expect(resolveWorkerLimits().maxTriangles).toBe(3);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("环境变量写成非法正整数 → 解析即抛错（fail closed，不静默回落默认值）", () => {
    expect(() => resolveWorkerLimits({ LEMO_WORKER_MAX_TRIANGLES: "3M" })).toThrow(/非法/);
    expect(() => resolveWorkerLimits({ LEMO_WORKER_MAX_MESHES: "0" })).toThrow(/非法/);
    expect(() => resolveWorkerLimits({ LEMO_WORKER_TASK_TIMEOUT_MS: "-1" })).toThrow(/非法/);
  });
});

/* ============================================================
 * ③ 加工失败隔离
 * ============================================================ */

describe("R-16③ 失败隔离：单件抛错（含失败回写再抛）不影响同批其他任务", () => {
  it("A 取件抛错且 fail 回写也抛错 → runOnce 不 reject，B 仍成功", async () => {
    const pb = stubPb({ jobs: [job("bad"), job("good")], failThrowsFor: new Set(["bad"]) });
    const transport = {
      name: "stub",
      head: async (key: string) => {
        if (key.includes("bad")) throw new Error("stub: OSS 取件失败");
        return { size: 1024 };
      },
      get: async () => makeGlb(),
      put: vi.fn(),
    };

    const done = await mainLoop({
      pb,
      transport,
      io: okIo(),
      idleMs: 0,
      maxIdlePasses: 2,
      sweepEveryMs: 3600_000,
      reclaimEveryMs: 3600_000,
      orphansEveryMs: 3600_000,
    });

    expect(done).toBe(2); // 失败件计入已处理，成功件也跑到
    expect(pb.calls.some((c) => c.fn === "fail" && c.id === "bad")).toBe(true);
    expect(pb.calls.some((c) => c.fn === "succeed" && c.id === "good")).toBe(true);
  });

  it("claimNext 抛错一次后恢复 → mainLoop 不 reject，后续任务照常加工", async () => {
    const pb = stubPb({ jobs: [job("after-claim-error")] });
    const realClaim = pb.claimNext.bind(pb);
    let throwOnce = true;
    pb.claimNext = async () => {
      if (throwOnce) {
        throwOnce = false;
        throw new Error("stub: 领取瞬时失败");
      }
      return realClaim();
    };
    const transport = {
      name: "stub",
      head: async () => ({ size: 1024 }),
      get: async () => makeGlb(),
      put: vi.fn(),
    };
    const done = await mainLoop({
      pb,
      transport,
      io: okIo(),
      idleMs: 0,
      maxIdlePasses: 3,
      sweepEveryMs: 3600_000,
      reclaimEveryMs: 3600_000,
      orphansEveryMs: 3600_000,
    });
    expect(done).toBe(1);
    expect(pb.calls.some((c) => c.fn === "succeed" && c.id === "after-claim-error")).toBe(true);
  });
});

/* ============================================================
 * ④ 队列恢复
 * ============================================================ */

describe("R-16④ 队列恢复：崩溃遗留租约由下一次启动回收并重试，且只计一次尝试", () => {
  it("启动回收撞 PB 瞬时错误不拖垮 worker；过期租约随后被回收、重领、加工成功", async () => {
    // 模拟崩溃现场：进程已死，任务仍是 running、租约早已过期、attempts=1（死前领过一次）
    const crashed = job("recovered", { status: "running", attempts: 1, leaseUntil: "2000-01-01 00:00:00" });
    const pb = stubPb({ jobs: [crashed], reclaimThrows: 1 });
    let reclaimed = false;
    pb.reclaimStale = async () => {
      pb.calls.push({ fn: "reclaimStale" });
      if (!reclaimed) {
        reclaimed = true;
        throw new Error("stub: 启动瞬间 PB 不可用");
      }
      // 真钩子 reclaim-one：只把 running 退回 pending，不动 attempts（不重复计费）
      if (crashed.status !== "running") return { reclaimed: 0, failed: 0 };
      crashed.status = "pending";
      return { reclaimed: 1, failed: 0 };
    };
    // 真钩子 claim：领取时 attempts+1，且只 +1
    pb.claimNext = async () => {
      pb.calls.push({ fn: "claimNext" });
      if (!reclaimed || crashed.status !== "pending") return null;
      crashed.status = "running";
      crashed.attempts += 1;
      return crashed;
    };
    // 真钩子 settle(succeeded)：终态落库，之后回收/领取都不再命中
    pb.succeed = async (id: string, patch: unknown) => {
      pb.calls.push({ fn: "succeed", id, patch });
      if (id === crashed.id) crashed.status = "succeeded";
      return true;
    };
    const transport = {
      name: "stub",
      head: async () => ({ size: 1024 }),
      get: async () => makeGlb(),
      put: vi.fn(),
    };

    const done = await mainLoop({
      pb,
      transport,
      io: okIo(),
      idleMs: 0,
      maxIdlePasses: 3,
      sweepEveryMs: 3600_000,
      reclaimEveryMs: 0,
      orphansEveryMs: 3600_000,
    });

    expect(done).toBe(1);
    expect(pb.calls.filter((c) => c.fn === "reclaimStale").length).toBeGreaterThanOrEqual(2);
    expect(pb.calls.some((c) => c.fn === "succeed" && c.id === "recovered")).toBe(true);
    // 一次崩溃 + 一次重启重领 = attempts 2；回收本身不得再加次数
    expect(crashed.attempts).toBe(2);
    expect(crashed.status).toBe("succeeded");
  });
});
