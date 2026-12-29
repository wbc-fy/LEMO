import { createChatSettlement } from "../../../../services/ai";
import { reportUsage } from "../quota";
import type { UsageState } from "../providers/types";
import { sanitizeKnowledgeMetrics, type KnowledgeMetrics } from "@/lib/knowledge/metrics";

// 保留原调用签名，仍由服务端额度接口按预留请求号执行幂等结算。
export function chatSettlement(token: string, requestId: string) {
  return createChatSettlement<KnowledgeMetrics, UsageState>(
    token, requestId, reportUsage, sanitizeKnowledgeMetrics,
  );
}
