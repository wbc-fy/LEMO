import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import { chatSettlement } from "@/lib/agent/chat/usage";
import { emptyKnowledgeMetrics, type KnowledgeMetrics } from "@/lib/knowledge/metrics";
import type { ProviderTiming, UsageState } from "@/lib/agent/providers/types";
import type { UsageReport } from "@/lib/agent/quota";

const report = vi.hoisted(() => vi.fn<(token: string, id: string, usage: UsageReport) => Promise<boolean>>());
vi.mock("@/lib/agent/quota", () => ({ reportUsage: report }));

const token = "synthetic", requestId = "request-0001";
const turn = () => {
  const knowledgeMetrics = emptyKnowledgeMetrics({
    mode: "off", limit: 3, activeAtStart: 1, skipReason: "disabled", processStartedAt: new Date().toISOString(),
  });
  return {
    input: 10, output: 4, intentInput: 3, intentOutput: 2, firstTokenMs: 5, startedAt: Date.now() - 100,
    status: "done", usageState: "partial" as const, knowledgeMetrics, providerTimings: [],
    concurrency: knowledgeMetrics.concurrency,
  };
};

beforeEach(() => { report.mockReset().mockResolvedValue(true); });
afterEach(() => { vi.restoreAllMocks(); });

it("旧入口保留完整指标和用量类型，结算合并意图与回答开销", async () => {
  const { settleTurn } = chatSettlement(token, requestId);
  type Turn = Parameters<typeof settleTurn>[0];
  expectTypeOf<Turn["usageState"]>().toEqualTypeOf<UsageState>();
  expectTypeOf<Turn["providerTimings"]>().toEqualTypeOf<ProviderTiming[]>();
  expectTypeOf<Turn["knowledgeMetrics"]>().toEqualTypeOf<KnowledgeMetrics>();
  await settleTurn(turn());
  expect(report).toHaveBeenCalledExactlyOnceWith(token, requestId, expect.objectContaining({
    input: 13, output: 6, firstTokenMs: 5, usageState: "partial", status: "done",
    knowledgeMetrics: expect.objectContaining({ timings: expect.objectContaining({ firstTokenMs: 5 }) }),
  }));
});

it("提前退出只结算真实零用量，不另建请求号", async () => {
  await chatSettlement(token, requestId).settleEarly("history_read_failed");
  expect(report).toHaveBeenCalledExactlyOnceWith(token, requestId, {
    input: 0, output: 0, status: "error", firstTokenMs: 0, usageState: "complete", reason: "history_read_failed",
  });
});

it("额外正文导致指标丢弃，未知用量仍按原请求号上报", async () => {
  const value = turn();
  const knowledgeMetrics = { ...value.knowledgeMetrics, prompt: "不应入账" };
  await chatSettlement(token, requestId).settleTurn({ ...value, knowledgeMetrics, usageState: "unknown" });
  expect(report).toHaveBeenCalledExactlyOnceWith(token, requestId, {
    input: 13, output: 6, firstTokenMs: 5, usageState: "unknown", status: "done",
  });
});

it("响应不确定或异常都留待后台对账，不自动重试或阻断回答", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  report.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("模拟超时"));
  await chatSettlement(token, requestId).settleTurn(turn());
  await chatSettlement(token, "request-0002").settleEarly("history_read_failed");
  expect(report.mock.calls.map(call => call[1])).toEqual([requestId, "request-0002"]);
  expect(log).toHaveBeenCalledTimes(2);
});
