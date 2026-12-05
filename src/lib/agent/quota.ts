import "server-only";

import { pbBase } from "./auth";

export type QuotaResult =
  | { kind: "ok"; remaining: number }
  | { kind: "quota"; message: string }
  | { kind: "unreachable" };

/** 内部凭证头：只有 web 服务端 env 有；PB 侧配了同名 secret 才校验（V3.1.1 信任边界）。 */
function internalHeaders(): Record<string, string> {
  const key = process.env.LEMO_INTERNAL_SECRET;
  return key ? { "X-Lemo-Internal-Key": key } : {};
}

/** 消耗一次提问额度：PB 终端路由内事务原子自增 + 个人/全局双闸（agent.pb.js）。 */
export async function consumeQuota(token: string): Promise<QuotaResult> {
  let res: Response;
  try {
    res = await fetch(`${pbBase()}/api/lemo/agent/usage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...internalHeaders() },
      body: JSON.stringify({ action: "consume" }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { kind: "unreachable" };
  }
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { kind: "quota", message: body?.error ?? "今日额度已用完" };
  }
  if (!res.ok) return { kind: "unreachable" };
  const body = (await res.json().catch(() => null)) as { remaining?: number } | null;
  return { kind: "ok", remaining: body?.remaining ?? 0 };
}

export type UsageReport = {
  input: number;
  output: number;
  /** done / error / aborted —— 失败请求的 token 消耗同样要记，正是要看的那部分 */
  status: string;
  /** 首字用时（毫秒）：从请求进来到第一个 text_delta / tool_start */
  firstTokenMs?: number;
};

/**
 * 回合结束后记账（观测用，失败不影响对话）：token、错误/中断计数、首 token 用时。
 * 服务端按日聚合到 agent_usage_daily（迁移 1797900000）。
 */
export function reportUsage(token: string, usage: UsageReport): void {
  void fetch(`${pbBase()}/api/lemo/agent/usage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...internalHeaders() },
    body: JSON.stringify({ action: "tokens", ...usage }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}
