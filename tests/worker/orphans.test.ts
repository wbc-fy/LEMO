import { describe, expect, it, vi } from "vitest";
import { planOrphanSweep, parseArtifactKey, assertRetentionMs, assertCompleteSnapshot, summarizeKept } from "../../worker/orphans.mjs";
import { sweepOrphansOnce } from "../../worker/index.mjs";

/**
 * 孤儿巡检（#93 最终整改）：
 * - 只读：没有任何删除分支；
 * - 快照必须 complete + totalItems，不完整快照不得被当成空引用集；
 * - lastModified 缺失/非法 → 保留；保留期非法 → 抛错；
 * - 真实调用链（sweepOrphansOnce）契约统一。
 */
const DAY = 86400000;
const NOW = Date.parse("2026-12-06T00:00:00Z");
const OLD = new Date(NOW - 30 * DAY).toISOString();
const FRESH = new Date(NOW - 1 * DAY).toISOString();
const key = (base: string, token: string, version = "v1") => `${base}.processed.${version}${token ? "-" + token : ""}.glb`;
const refs = (over: Record<string, unknown> = {}) => ({
  complete: true,
  outputKeys: [],
  processedKeys: [],
  inflightTokens: [],
  totalItems: { jobs: 0, parts: 0 },
  ...over,
});

describe("快照完整性契约", () => {
  it("缺 complete / 缺集合 / 缺 totalItems → 拒绝巡检", () => {
    expect(() => planOrphanSweep({ entries: [], references: {} as never })).toThrow(/complete/);
    expect(() =>
      planOrphanSweep({ entries: [], references: { complete: true, outputKeys: [] } as never })
    ).toThrow(/不完整/);
    expect(() =>
      planOrphanSweep({ entries: [], references: refs({ totalItems: undefined }) as never })
    ).toThrow(/totalItems/);
  });

  it("引用数超过记录总数 → 快照异常，拒绝巡检", () => {
    expect(() =>
      assertCompleteSnapshot(refs({ outputKeys: ["a", "b"], totalItems: { jobs: 1, parts: 0 } }))
    ).toThrow(/引用数大于记录总数/);
  });

  it("非法保留期 → RangeError", () => {
    for (const bad of [0, -1, NaN, Infinity, "7"]) {
      expect(() => assertRetentionMs(bad as never)).toThrow(RangeError);
    }
  });
});

describe("planOrphanSweep", () => {
  it("任务产物与作品展示引用都受保护", () => {
    const a = key("mod-parts/u/a", "t1");
    const b = key("mod-parts/u/b", "t2");
    const plan = planOrphanSweep({
      entries: [{ key: a, lastModified: OLD }, { key: b, lastModified: OLD }],
      references: refs({ outputKeys: [a], processedKeys: [b], totalItems: { jobs: 1, parts: 1 } }),
      now: NOW,
    });
    expect(plan.dryRunOnly).toBe(true);
    expect(plan.deletable).toEqual([]);
    expect(plan.kept.map((k) => k.reason)).toEqual(["referenced", "referenced"]);
  });

  it("时间戳缺失/非法 → unknown-age 保留", () => {
    const plan = planOrphanSweep({
      entries: [{ key: key("mod-parts/u/a", "t1") }, { key: key("mod-parts/u/b", "t2"), lastModified: "nope" }],
      references: refs(),
      now: NOW,
    });
    expect(plan.deletable).toEqual([]);
    expect(summarizeKept(plan.kept)).toEqual({ "unknown-age": 2 });
  });

  it("候选 / 在途 / 保留期 / 无 token / 未知形态分类正确", () => {
    const stale = key("mod-parts/u/c", "old2");
    const plan = planOrphanSweep({
      entries: [
        { key: stale, lastModified: OLD },
        { key: key("mod-parts/u/a", "live"), lastModified: OLD },
        { key: key("mod-parts/u/b", "old1"), lastModified: FRESH },
        { key: "mod-parts/u/d.processed.v1.glb", lastModified: OLD },
        { key: "mod-parts/u/e.glb", lastModified: OLD },
      ],
      references: refs({ inflightTokens: ["live"] }),
      now: NOW,
    });
    expect(plan.deletable).toEqual([stale]);
    expect(summarizeKept(plan.kept)).toEqual({ inflight: 1, fresh: 1, "no-token": 1, unknown: 1 });
  });
});

describe("sweepOrphansOnce 真实调用链（只读）", () => {
  const snapshot = () =>
    refs({ outputKeys: ["mod-parts/u/a.processed.v1-official.glb"], totalItems: { jobs: 1, parts: 1 } });

  it("transport 不支持列举 → 跳过并提示人工 rclone 巡检", async () => {
    const log = vi.fn();
    const r = await sweepOrphansOnce({ pb: {}, transport: { head: vi.fn() } as never, log });
    expect(r.dryRun).toBe(true);
    expect(r.skipped).toBe("transport-no-list");
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ ev: "sweep-orphans-skip" }));
  });

  it("有列举能力：统一 references 契约，输出计划且不删除", async () => {
    const log = vi.fn();
    const del = vi.fn();
    const transport = {
      list: async () => [
        { key: "mod-parts/u/a.processed.v1-old.glb", lastModified: new Date(Date.now() - 30 * DAY).toISOString() },
      ],
      del,
    };
    const pb = { orphanSnapshot: async () => snapshot() };
    const r = await sweepOrphansOnce({ pb, transport, log });
    expect(r.dryRun).toBe(true);
    expect(r.plan?.deletable).toEqual(["mod-parts/u/a.processed.v1-old.glb"]);
    expect(del).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ ev: "sweep-orphans-plan" }));
  });

  it("快照不完整 → 直接抛错（不把缺失当空集）", async () => {
    const pb = { orphanSnapshot: async () => ({ outputKeys: [], processedKeys: [] }) };
    await expect(
      sweepOrphansOnce({ pb, transport: { list: async () => [] } as never, log: vi.fn() })
    ).rejects.toThrow(/complete/);
  });
});

describe("parseArtifactKey", () => {
  it("解析批次键与无 token 键", () => {
    expect(parseArtifactKey("mod-parts/u/a.processed.v1-abc123.glb")).toEqual({ base: "mod-parts/u/a", version: "v1", token: "abc123" });
    expect(parseArtifactKey("mod-parts/u/a.processed.v1.glb")).toMatchObject({ token: "" });
    expect(parseArtifactKey("mod-parts/u/a.glb")).toBeNull();
  });
});
