/**
 * M1-h worker 清扫（sweepOnce）契约测试：删行 30 天后清对象、留任务行。
 * 边界：行还在不碰字节（撤稿≠删除）、stage=swept 不重扫、del 失败保留重试
 * （已成功删除的键由 transport 按幂等处理）、cutoff 用 PB autodate 存储形（空格非 T）。
 */
import { describe, expect, it, vi } from "vitest";

import { sweepOnce } from "../../worker/index.mjs";
import { Pb } from "../../worker/pb.mjs";

const job = (over: Record<string, unknown> = {}) => ({
  id: "job1",
  partId: "mp1",
  inputKey: "mod-parts/u/1.glb",
  outputKey: "mod-parts/u/1.processed.v1.glb",
  stage: "verify",
  ...over,
});

function stubs(jobs: unknown[], partExists: boolean) {
  const dels: string[] = [];
  const stages: Array<[string, string]> = [];
  let cutoff = "";
  const pb = {
    listStaleJobs: async (c: string) => {
      cutoff = c;
      return jobs;
    },
    assetReferenced: async () => partExists,
    markStage: async (id: string, stage: string) => {
      stages.push([id, stage]);
    },
  };
  const transport = {
    name: "stub",
    del: async (k: string) => {
      dels.push(k);
    },
  };
  return { pb, transport, dels, stages, getCutoff: () => cutoff };
}

describe("sweepOnce：删行 30 天清对象、留任务行", () => {
  it.each([403, 429, 500])("作品查询返回 %i 时保留所有文件", async status => {
    const client = new Pb({ baseUrl: "http://fixture.invalid", identity: "test", password: "local" });
    const s = stubs([job()], false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ token: "fixture" }))
      .mockResolvedValueOnce(new Response(null, { status })));
    try {
      await expect(sweepOnce({ pb: { ...s.pb, assetReferenced: client.assetReferenced.bind(client) }, transport: s.transport })).rejects.toThrow(String(status));
      expect(s.dels).toEqual([]);
      expect(s.stages).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
  it("改件行还在（撤稿/下架）→ 一个字节都不碰", async () => {
    const s = stubs([job()], true);
    const n = await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(n).toBe(0);
    expect(s.dels).toEqual([]);
    expect(s.stages).toEqual([]);
  });

  it("改件行已删 → 删 input+output 两对象、任务行盖 swept 保留（转化率分母）", async () => {
    const s = stubs([job()], false);
    const n = await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(n).toBe(1);
    expect(s.dels).toEqual(["mod-parts/u/1.glb", "mod-parts/u/1.processed.v1.glb"]);
    expect(s.stages).toEqual([["job1", "swept"]]);
  });

  it("stage=swept 不重扫（清扫自身幂等）", async () => {
    const s = stubs([job({ stage: "swept" })], false);
    const n = await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(n).toBe(0);
    expect(s.dels).toEqual([]);
  });

  it("del 失败 → 保留任务供下轮重试", async () => {
    const s = stubs([job()], false);
    s.transport.del = async () => {
      throw new Error("stub: 桶抽风");
    };
    const n = await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(n).toBe(0);
    expect(s.stages).toEqual([]);
  });

  it("cutoff 用 PB autodate 存储形（空格分隔，不是 ISO 的 T）——字符串比较才成立", async () => {
    const s = stubs([], false);
    await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(s.getCutoff()).not.toContain("T");
    expect(s.getCutoff()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  });

  it("无 partId 的脏任务行跳过（不拿空 id 去查行）", async () => {
    const s = stubs([job({ partId: "" })], false);
    const n = await sweepOnce({ pb: s.pb, transport: s.transport });
    expect(n).toBe(0);
    expect(s.dels).toEqual([]);
  });
});
