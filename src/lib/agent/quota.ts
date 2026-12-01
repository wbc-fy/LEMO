import "server-only";

import { pbBase } from "./auth";

export type QuotaResult =
  | { kind: "ok"; remaining: number }
  | { kind: "quota"; message: string }
  | { kind: "unreachable" };

/** 消耗一次提问额度：PB 终端路由内事务原子自增 + 个人/全局双闸（agent.pb.js）。 */
export async function consumeQuota(token: string): Promise<QuotaResult> {
  let res: Response;
  try {
    res = await fetch(`${pbBase()}/api/lemo/agent/usage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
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

/** 回合结束后记账 token（观测用，失败不影响对话） */
export function reportTokens(token: string, input: number, output: number): void {
  void fetch(`${pbBase()}/api/lemo/agent/usage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "tokens", input, output }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}