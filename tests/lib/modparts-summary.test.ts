/** B2 残留润色契约：succeeded 行 stageLabel 收敛终态（批 1 遗留「校验中」误显示）。 */
import { describe, expect, it } from "vitest";
import { mapJobSummary } from "../../src/lib/api/modparts";

describe("mapJobSummary：succeeded 终态收敛", () => {
  it("succeeded + stage=verify → 加工完成（不再显示校验中）", () => {
    const s = mapJobSummary({ id: "j1", partId: "p1", status: "succeeded", stage: "verify" });
    expect(s.stageLabel).toBe("加工完成");
    expect(s.nextStep).toBe("加工完成，可预览与发布");
  });

  it("succeeded + stage=skipped → STL 直播原件（不加工语义保留）", () => {
    const s = mapJobSummary({ id: "j2", partId: "p1", status: "succeeded", stage: "skipped" });
    expect(s.stageLabel).toBe("STL 直播原件");
  });

  it("running + stage=verify 仍显示校验中（在途语义不受收敛影响）", () => {
    const s = mapJobSummary({ id: "j3", partId: "p1", status: "running", stage: "verify" });
    expect(s.stageLabel).toBe("校验中");
  });

  it("failed 行 failKind 分档不受影响", () => {
    const s = mapJobSummary({ id: "j4", partId: "p1", status: "failed", stage: "download", error: "HEAD 404 NoSuchKey" });
    expect(s.failKind).toBe("missing_object");
    expect(s.stageLabel).toBe("取文件中");
  });
});