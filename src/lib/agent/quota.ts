import "server-only";

import { pbBase } from "./auth";
import type { UsageState } from "./providers/types";

export type QuotaResult =
  | { kind: "ok"; remaining: number; duplicate?: boolean }
  | { kind: "quota"; message: string }
  | { kind: "unreachable" };

/** 内部凭证头：只有 web 服务端 env 有；PB 侧配了同名 secret 才校验（V3.1.1 信任边界）。 */
function internalHeaders(): Record<string, string> {
  const key = process.env.LEMO_INTERNAL_SECRET;
  return key ? { "X-Lemo-Internal-Key": key } : {};
}

/**
 * 消耗一次提问额度：PB 终端路由内事务原子自增 + 个人/全局双闸（agent.pb.js）。
 * requestId 是请求级幂等键：同一次提问重试/双击只扣一次，PB 原样返回首次的 remaining。
 */
export async function consumeQuota(token: string, requestId: string): Promise<QuotaResult> {
  let res: Response;
  try {
    res = await fetch(`${pbBase()}/api/lemo/agent/usage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...internalHeaders() },
      body: JSON.stringify({ action: "consume", requestId }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { kind: "unreachable" };
  }
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { kind: "quota", message: body?.error ?? "今日额度已用完" };
  }
  if (res.ok) {
    /* 200 也必须严格校验结构：缺字段/解析失败一律按 unreachable 处理，
       宁可本次对话失败，也不能"以为扣成功"就继续跑模型（复审 P2）。 */
    const body = (await res.json().catch(() => null)) as
      | { ok?: unknown; remaining?: unknown; duplicate?: unknown }
      | null;
    const remaining = body?.remaining;
    if (
      !body ||
      body.ok !== true ||
      typeof remaining !== "number" ||
      !Number.isSafeInteger(remaining) ||
      remaining < -1 ||
      typeof body.duplicate !== "boolean"
    ) {
      return { kind: "unreachable" };
    }
    return { kind: "ok", remaining, duplicate: body.duplicate };
  }
  return { kind: "unreachable" };
}

export type UsageReport = {
  input: number;
  output: number;
  /** done / error / aborted —— 失败请求的 token 消耗同样要记，正是要看的那部分 */
  status: string;
  /** 首字用时（毫秒）：从请求进来到第一个 text_delta / tool_start */
  firstTokenMs?: number;
  /** 用量完整性三态：complete / partial / unknown（unknown 不是 0 消耗） */
  usageState?: UsageState;
  /** 提前退出原因（建会话/读历史/落消息失败），写进请求行的 settleStatus */
  reason?: string;
  /** P2-F1：知识检索运行指标（只含计数/耗时，不含用户内容） */
  knowledgeMetrics?: Record<string, unknown>;
};

/**
 * 回合结束后结算（幂等）：同 requestId 重复调用只记一次账
 * （PB 侧先 reserved→settled 条件更新，赢家才写个人 + 全局日账本）。
 *
 * 返回是否结算成功：调用方 await 后即使失败也不影响已发给用户的回答；
 * 失败时请求行可能仍为 reserved（也可能事务已提交但响应超时），由后续对账任务发现
 * （本批不做自动重试）。
 */
export async function reportUsage(token: string, requestId: string, usage: UsageReport): Promise<boolean> {
  try {
    const res = await fetch(`${pbBase()}/api/lemo/agent/usage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...internalHeaders() },
      body: JSON.stringify({ action: "tokens", requestId, ...usage }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
