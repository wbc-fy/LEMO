import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeLocalTransport } from "../../worker/transport-local.mjs";
import { makeOssTransport } from "../../worker/transport-oss.mjs";
import { sweepOrphansOnce } from "../../worker/index.mjs";

/**
 * 真实 transport 能力（#93 复审）：
 *   - local transport 的 list() 真的能列举（含 size/lastModified，供身份校验）；
 *   - 真实 OSS transport 没有列举能力 → sweepOrphansOnce 走"跳过"分支，且**不联网**。
 */
describe("local transport 列举（真实文件系统）", () => {
  it("列出产物键与 size/lastModified，并按前缀过滤", async () => {
    const inDir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-tl-in-"));
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-tl-out-"));
    const transport = makeLocalTransport({ inDir, outDir });
    await transport.put("mod-parts/u/a.processed.v1-old.glb", new Uint8Array([1, 2, 3]));
    await transport.put("mod-parts/u/b.glb", new Uint8Array([4]));

    const all = (await transport.list("mod-parts/")) as { key: string; size: number; lastModified: string }[];
    expect(all.map((x) => x.key).sort()).toEqual(["mod-parts/u/a.processed.v1-old.glb", "mod-parts/u/b.glb"]);
    const old = all.find((x) => x.key.includes("processed"));
    expect(old?.size).toBe(3);
    expect(typeof old?.lastModified).toBe("string");
    expect(Number.isFinite(Date.parse(old?.lastModified ?? ""))).toBe(true);

    const filtered = await transport.list("mod-parts/u/a");
    expect(filtered).toHaveLength(1);
  });
});

describe("OSS transport 无列举能力（不联网）", () => {
  it("不暴露 list()，sweepOrphansOnce 走跳过分支并提示 rclone 清单", async () => {
    /* 假凭据即可：构造 transport 不发起任何请求 */
    const oss = makeOssTransport({
      ak: "fake-ak",
      sk: "fake-sk",
      bucket: "fake-bucket",
      endpoint: "oss-cn-beijing.aliyuncs.com",
    });
    expect(typeof (oss as unknown as { list?: unknown }).list).toBe("undefined");

    const log = vi.fn();
    const pb = { orphanSnapshot: vi.fn() };
    const result = await sweepOrphansOnce({ pb, transport: oss as never, log });
    expect(result.dryRun).toBe(true);
    expect(result.skipped).toBe("transport-no-list");
    expect(pb.orphanSnapshot).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ ev: "sweep-orphans-skip" }));
  });
});
