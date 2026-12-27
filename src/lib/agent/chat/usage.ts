import { reportUsage } from "../quota";
import type { ProviderTiming, UsageState } from "../providers/types";
import { sanitizeKnowledgeMetrics, type KnowledgeMetrics } from "@/lib/knowledge/metrics";

type TurnUsage = {
  input: number;
  output: number;
  usageState: UsageState;
  intentInput: number;
  intentOutput: number;
  status: string;
  firstTokenMs: number;
  startedAt: number;
  knowledgeMetrics: KnowledgeMetrics;
  providerTimings: ProviderTiming[];
  concurrency: KnowledgeMetrics["concurrency"];
};

// 同一笔额度预留沿用同一个请求号。失败留给后台对账，不能重扣或阻断回答。
export function chatSettlement(token: string, requestId: string) {
  /* 额度已扣、但还没进流就失败的路径（建会话/读历史/落 user 消息）必须显式结算，
     否则请求行会永远停在 reserved。这类失败发生在模型调用之前 → 真实零 token。 */
  const settleEarly = async (reason: string) => {
    try {
      const ok = await reportUsage(token, requestId, {
        input: 0,
        output: 0,
        status: "error",
        firstTokenMs: 0,
        usageState: "complete",
        reason,
      });
      if (!ok) {
        console.log(
          `[agent] 提前退出结算未成功（stage=${reason} request=${requestId}；事务可能已提交也可能未提交，留待对账）`
        );
      }
    } catch (err) {
      console.log(
        `[agent] 提前退出结算异常（stage=${reason} request=${requestId}；留待对账）: ${String(err)}`
      );
    }
  };

  async function settleTurn({
    input, output, intentInput, intentOutput, status, firstTokenMs, usageState, startedAt,
    knowledgeMetrics, providerTimings, concurrency,
  }: TurnUsage) {
    try {
      const safeMetrics = sanitizeKnowledgeMetrics({
        ...knowledgeMetrics,
        providerTimings,
        timings: {
          firstTokenMs,
          knowledgeTurnMs: knowledgeMetrics.timings.knowledgeTurnMs,
          totalMs: Date.now() - startedAt,
        },
        concurrency,
      });
      const settled = await reportUsage(token, requestId, {
        input: input + intentInput,
        output: output + intentOutput,
        status,
        firstTokenMs,
        usageState,
        ...(safeMetrics ? { knowledgeMetrics: safeMetrics as unknown as Record<string, unknown> } : {}),
      });
      if (!settled) console.log("[agent] usage 结算未成功（可能已提交也可能未提交，留待对账）: " + requestId);
    } catch (err) {
      console.log("[agent] usage 结算异常（留待对账）: " + String(err));
    }
  }
  return { settleEarly, settleTurn };
}
