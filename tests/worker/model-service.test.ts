import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import * as legacy from "../../worker/index.mjs";
import * as service from "../../services/model-worker/index.mjs";
import { countPieces, makeIO, PIPELINE_VERSION } from "../../worker/process.mjs";
import { TaskTimeoutError } from "../../worker/limits.mjs";
import { TaskTimeoutError as ServiceTimeout } from "../../services/model-worker/limits.mjs";
import { DEFAULT_TASK_CHILD } from "../../worker/task-runner.mjs";

// 单个三角形，包含真实 POSITION 数据。无需加载站内模型或联网。
function triangle() {
  const positions = Buffer.from(new Float32Array([0,0,0, 1,0,0, 0,1,0]).buffer);
  const json = JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0,0,0], max: [1,1,0] }],
    bufferViews: [{ buffer: 0, byteLength: positions.length }], buffers: [{ byteLength: positions.length }],
  });
  const metadata = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const words = (...values: number[]) => {
    const out = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => out.writeUInt32LE(v, i * 4));
    return out;
  };
  return Buffer.concat([words(0x46546c67, 2, 28 + metadata.length + positions.length,
    metadata.length, 0x4e4f534a), metadata, words(positions.length, 0x004e4942), positions]);
}

it("旧入口与服务共用同一轮询、清理、限额和隔离进程入口", () => {
  for (const key of Object.keys(legacy) as Array<keyof typeof legacy>) expect(legacy[key]).toBe(service[key]);
  expect(TaskTimeoutError).toBe(ServiceTimeout);
  expect(DEFAULT_TASK_CHILD).toBe(fileURLToPath(new URL("../../worker/task-child.mjs", import.meta.url)));
});

it("保留 PB 领取和租约结算，合成模型经隔离子进程加工后能由旧接口解码", async () => {
  const input = triangle();
  const job = { id: "synthetic", partId: "part", inputKey: "mod-parts/test.glb", leaseToken: "lease" };
  const pb = {
    claimNext: vi.fn(async () => job), setStage: vi.fn(), heartbeat: async () => true,
    assertLease: vi.fn(async () => true), succeed: vi.fn(async () => true), fail: vi.fn(),
  };
  const put = vi.fn(async (_key: string, _bytes: Uint8Array) => {});
  const transport = { name: "memory", head: async () => ({ size: input.length }), get: async () => input, put };
  const result = await service.runOnce({ pb, transport, executor: "child", taskTimeoutMs: 30000 });
  expect(result).toMatchObject({ ok: true, stats: { pieces: 1 }, complexity: { triangles: 1 } });
  expect(pb.claimNext).toHaveBeenCalledTimes(1);
  expect(pb.assertLease).toHaveBeenCalledWith(job.id, job.leaseToken);
  expect(put).toHaveBeenCalledTimes(1);
  const [outputKey, bytes] = put.mock.calls[0];
  expect(outputKey).toBe("mod-parts/test.processed." + PIPELINE_VERSION + "-lease.glb");
  expect(pb.succeed).toHaveBeenCalledWith(job.id, {
    outputKey, pieces: 1, optimizedBytes: bytes.length, originalBytes: input.length,
    sourceSha: createHash("sha256").update(input).digest("hex"),
  }, job.leaseToken);
  expect(pb.fail).not.toHaveBeenCalled();
  expect(await countPieces(await makeIO(), bytes)).toBe(1);
}, 35000);
