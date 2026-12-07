/**
 * R-16 跟进：worker 复杂度边界补测（先红后绿）
 *
 * 上一轮只拦了「字节数 / 三角面 / 网格数」三条。仍有三类件能钻进解码器：
 *   ① 顶点/图元/节点/accessor 元素数量异常（网格数少但每网格塞满顶点，weld/dedup 逐项过链）；
 *   ② 内嵌纹理由 bufferView 指向 BIN：worker 当前不解像素，但将来加纹理处理或播放端解码时，
 *      单图 16K×16K 的 RGBA 展开就是 1GB；
 *   ③ STL 直接跳过加工，但仍要按「二进制 84 + 50×面数」估算面数，防止放开字节上限后
 *      几百万面的 STL 直接进播放链路。
 *
 * 全部边界走 env；非法 env 值必须让解析直接抛错（fail closed），不能静默回落默认值。
 * 负向断言物是「readBinary 一次都没被调用」：闸门必须在解码之前。
 */
import { describe, expect, it, vi } from "vitest";

import { runOnce } from "../../worker/index.mjs";
import { resolveWorkerLimits } from "../../worker/limits.mjs";
import { MB, makeGlb, job, stubPb } from "./helpers";

/** 旧三条默认上限的宽松值：确保被测试的新闸门是唯一失败原因 */
const BASE = { maxGlbBytes: MB, maxTriangles: 1_000_000, maxMeshes: 10_000, taskTimeoutMs: 5000 };

function gateIo() {
  const readBinary = vi.fn(async () => {
    throw new Error("stub: 不该走到解码");
  });
  return { readBinary, writeBinary: async () => new Uint8Array([1]) };
}

function transportFor(glb: Uint8Array) {
  return {
    name: "stub",
    head: async () => ({ size: glb.length }),
    get: async () => glb,
    put: vi.fn(),
  };
}

async function expectRejected(
  glb: Uint8Array,
  limits: Record<string, unknown>,
  pattern: RegExp
): Promise<void> {
  const pb = stubPb([job("bounded")]);
  const io = gateIo();
  const r = await runOnce({ pb, transport: transportFor(glb), io, limits: { ...BASE, ...limits } });
  expect(r?.ok).toBe(false);
  const msg = String(pb.calls.find((c) => c.fn === "fail")?.patch || "");
  expect(msg).toMatch(pattern);
  // 闸门必须在 decode 之前：读不出 BIN、不实例化 Draco
  expect(io.readBinary).not.toHaveBeenCalled();
}

describe("R-16②（跟进）顶点 / 图元 / 节点 / accessor 元素边界", () => {
  it("顶点数超上限 → 明确报「顶点」，且未开始解码", async () => {
    // 每个 primitive 的 POSITION accessor.count = 2 面 × 3 = 6 顶点
    const glb = makeGlb({ meshes: 1, primitivesPerMesh: 1, trianglesPerPrimitive: 2 });
    await expectRejected(glb, { maxVertices: 5 }, /顶点/);
  });

  it("primitive 数量超上限 → 明确报「图元」", async () => {
    const glb = makeGlb({ meshes: 1, primitivesPerMesh: 4, trianglesPerPrimitive: 1 });
    await expectRejected(glb, { maxPrimitives: 3 }, /图元|primitive/);
  });

  it("场景节点数超上限 → 明确报「节点」", async () => {
    const glb = makeGlb({ meshes: 1, nodes: 5, trianglesPerPrimitive: 1 });
    await expectRejected(glb, { maxNodes: 4 }, /节点/);
  });

  it("accessor 元素总量超上限 → 明确报 accessor（防 morph/skin 类小块灌爆）", async () => {
    // 两条 accessor：POSITION 6 + indices 6 = 12 个元素
    const glb = makeGlb({ meshes: 1, primitivesPerMesh: 1, trianglesPerPrimitive: 2 });
    await expectRejected(glb, { maxAccessorElements: 11 }, /accessor/i);
  });

  it("各种上限都在同一件模型上按序生效（顶点超限先于图元）", async () => {
    const glb = makeGlb({ meshes: 1, primitivesPerMesh: 2, trianglesPerPrimitive: 2 });
    await expectRejected(glb, { maxVertices: 1, maxPrimitives: 1 }, /顶点/);
  });
});

describe("R-16②（跟进）纹理解码边界", () => {
  it("内嵌 PNG 解压后总字节超上限 → 报「纹理」，未交给解码器", async () => {
    // 64×64 RGBA = 16384 字节解码后；上限压到 1000
    const glb = makeGlb({ images: [{ width: 64, height: 64 }] });
    await expectRejected(glb, { maxTextureBytes: 1000 }, /纹理/);
  });

  it("单图边长超上限 → 报「纹理」+「边长」（64×64 的 RGBA 解压字节并不大，靠边长拦）", async () => {
    const glb = makeGlb({ images: [{ width: 300, height: 100 }] });
    await expectRejected(glb, { maxTextureSide: 256 }, /纹理[\s\S]*边长|边长/);
  });

  it("JPEG 头也能读尺寸（不是只认 PNG）", async () => {
    const { jpegBytes } = await import("./helpers");
    const glb = makeGlb({ images: [{ width: 1, height: 1, bytes: jpegBytes(512, 256) }] });
    await expectRejected(glb, { maxTextureSide: 300 }, /边长/);
  });

  it("外链纹理（uri 非 data:）在单文件 GLB 里 fail closed，不交给解码器赌", async () => {
    const glb = makeGlb({ images: [{ width: 8, height: 8 }], externalImageUri: true });
    await expectRejected(glb, {}, /外链|拒绝/);
  });

  it("图片 bufferView 越界 → fail closed", async () => {
    // bufferViews 只有 0/1/2，images[0] 指向不存在的 999
    const glb = makeGlb({ images: [{ width: 8, height: 8 }], imageBufferViewOverride: 999 });
    await expectRejected(glb, {}, /图片|纹理|bufferView|拒绝/);
  });
});

describe("R-16②（跟进）STL 三角面估算", () => {
  it("STL 按「84 + 50×面数」估算超限 → 报「STL」「三角面」，且不下载", async () => {
    const pb = stubPb([job("huge-stl", { inputKey: "mod-parts/owner_x/huge.stl" })]);
    const get = vi.fn();
    const headSize = 84 + 50 * 5000; // 估算 5000 面
    const r = await runOnce({
      pb,
      transport: { name: "stub", head: async () => ({ size: headSize }), get, put: vi.fn() },
      io: gateIo(),
      limits: { ...BASE, maxGlbBytes: MB, maxStlTriangles: 1000 },
    });
    expect(r?.ok).toBe(false);
    const msg = String(pb.calls.find((c) => c.fn === "fail")?.patch || "");
    expect(msg).toMatch(/STL/);
    expect(msg).toMatch(/三角面/);
    expect(get).not.toHaveBeenCalled();
  });

  it("小 STL 仍走 skipped 结案（闸门不是一刀切）", async () => {
    const pb = stubPb([job("small-stl", { inputKey: "mod-parts/owner_x/small.stl" })]);
    const r = await runOnce({
      pb,
      transport: { name: "stub", head: async () => ({ size: 84 + 50 * 10 }), get: vi.fn(), put: vi.fn() },
      io: {},
      limits: { ...BASE, maxStlTriangles: 1000 },
    });
    expect(r?.ok).toBe(true);
    const patch = pb.calls.find((c) => c.fn === "succeed")?.patch as { stage?: string };
    expect(patch?.stage).toBe("skipped");
  });
});

describe("R-16②（跟进）env 配置：默认值齐备，非法值拒绝启动", () => {
  it("默认值全部为正整数，且沿用上一轮三项", () => {
    const cfg = resolveWorkerLimits({});
    for (const key of [
      "taskTimeoutMs",
      "maxGlbBytes",
      "maxTriangles",
      "maxMeshes",
      "maxVertices",
      "maxPrimitives",
      "maxNodes",
      "maxAccessorElements",
      "maxTextureBytes",
      "maxTextureSide",
      "maxStlTriangles",
    ] as const) {
      expect(Number.isSafeInteger(cfg[key]), key).toBe(true);
      expect(cfg[key], key).toBeGreaterThan(0);
    }
  });

  it("新增 env 覆盖生效（不是写死的常量）", () => {
    const cfg = resolveWorkerLimits({
      LEMO_WORKER_MAX_VERTICES: "123",
      LEMO_WORKER_MAX_PRIMITIVES: "7",
      LEMO_WORKER_MAX_NODES: "9",
      LEMO_WORKER_MAX_ACCESSOR_ELEMENTS: "11",
      LEMO_WORKER_MAX_TEXTURE_BYTES: "13",
      LEMO_WORKER_MAX_TEXTURE_SIDE: "17",
      LEMO_WORKER_MAX_STL_TRIANGLES: "19",
    });
    expect(cfg.maxVertices).toBe(123);
    expect(cfg.maxPrimitives).toBe(7);
    expect(cfg.maxNodes).toBe(9);
    expect(cfg.maxAccessorElements).toBe(11);
    expect(cfg.maxTextureBytes).toBe(13);
    expect(cfg.maxTextureSide).toBe(17);
    expect(cfg.maxStlTriangles).toBe(19);
  });

  it.each([
    ["LEMO_WORKER_MAX_VERTICES", "1.5"],
    ["LEMO_WORKER_MAX_PRIMITIVES", "abc"],
    ["LEMO_WORKER_MAX_NODES", "0"],
    ["LEMO_WORKER_MAX_ACCESSOR_ELEMENTS", "-5"],
    ["LEMO_WORKER_MAX_TEXTURE_BYTES", "512M"],
    ["LEMO_WORKER_MAX_TEXTURE_SIDE", "8192px"],
    ["LEMO_WORKER_MAX_STL_TRIANGLES", ""],
  ])("%s=%s 非法 → 解析即抛错（fail closed）", (name, value) => {
    // 空串按现有纪律视为「未设置」，因此单独断言空串不抛；其余必须抛
    if (value === "") {
      expect(() => resolveWorkerLimits({ [name]: value })).not.toThrow();
      return;
    }
    expect(() => resolveWorkerLimits({ [name]: value })).toThrow(/非法/);
  });

  it("env 上限对 runOnce 直接生效（不传 limits 也拦住）", async () => {
    vi.stubEnv("LEMO_WORKER_MAX_PRIMITIVES", "1");
    try {
      const glb = makeGlb({ meshes: 1, primitivesPerMesh: 2, trianglesPerPrimitive: 1 });
      const pb = stubPb([job("env-prim")]);
      const io = gateIo();
      const r = await runOnce({ pb, transport: transportFor(glb), io, taskTimeoutMs: 5000 });
      expect(r?.ok).toBe(false);
      expect(String(pb.calls.find((c) => c.fn === "fail")?.patch || "")).toMatch(/图元/);
      expect(io.readBinary).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("全部边界内的合规件仍正常加工（正向对照）", async () => {
    const glb = makeGlb({ meshes: 2, primitivesPerMesh: 1, trianglesPerPrimitive: 2, nodes: 2 });
    const pb = stubPb([job("ok")]);
    const r = await runOnce({
      pb,
      transport: transportFor(glb),
      io: {
        readBinary: async () => ({
          transform: async () => {},
          getRoot: () => ({ getDefaultScene: () => null, listScenes: () => [], listMeshes: () => [], listNodes: () => [], listMaterials: () => [] }),
        }),
        writeBinary: async () => new Uint8Array([1, 2, 3]),
      },
      taskTimeoutMs: 5000,
    });
    expect(r?.ok).toBe(true);
    expect(pb.calls.some((c) => c.fn === "succeed")).toBe(true);
  });
});
