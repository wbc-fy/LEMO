import "server-only";

// 只约束结算真正读取的字段，完整指标、耗时阶段和用量状态由调用方传入。
type Metrics = {
  timings: { knowledgeTurnMs: number };
  concurrency: unknown;
  providerTimings?: unknown[];
};

type Report<State extends string> = (token: string, requestId: string, usage: {
  input: number;
  output: number;
  status: string;
  firstTokenMs: number;
  usageState: State | "complete";
  reason?: string;
  knowledgeMetrics?: Record<string, unknown>;
}) => Promise<boolean>;

export type TurnUsage<M extends Metrics, State extends string> = {
  input: number;
  output: number;
  usageState: State;
  intentInput: number;
  intentOutput: number;
  status: string;
  firstTokenMs: number;
  startedAt: number;
  knowledgeMetrics: M;
  providerTimings: NonNullable<M["providerTimings"]>;
  concurrency: M["concurrency"];
};

// 同一笔额度预留沿用同一个请求号。失败留给后台对账，不能重扣或阻断回答。
export function createChatSettlement<M extends Metrics, State extends string>(
  token: string,
  requestId: string,
  reportUsage: Report<State>,
  sanitizeKnowledgeMetrics: (value: unknown) => Record<string, unknown> | null,
) {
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
  }: TurnUsage<M, State>) {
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
        ...(safeMetrics ? { knowledgeMetrics: safeMetrics } : {}),
      });
      if (!settled) console.log("[agent] usage 结算未成功（可能已提交也可能未提交，留待对账）: " + requestId);
    } catch (err) {
      console.log("[agent] usage 结算异常（留待对账）: " + String(err));
    }
  }
  return { settleEarly, settleTurn };
}
