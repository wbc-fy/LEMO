import "server-only";

/**
 * P2-G S1：评测专用 Provider HTTP 调用预算（**默认关闭，不影响生产额度**）。
 *
 * 为什么单独做：
 *  - 生产 Agent 的额度是"用户/全站每日次数"，按 **Agent 请求** 计；
 *  - 评测关心的是 **真正打给供应商的 HTTP 调用**（回落 + 工具循环会放大），
 *    必须在**每次实际调用前**原子检查并扣减，达到上限立即停止，而不是事后统计。
 *
 * 开关：`LEMO_AI_EVAL_CALL_BUDGET`（正整数才启用；0/未设置 = 完全禁用，行为与原来一致）。
 * 计数与生产额度互不影响：不读也不写 `agent_usage_*`。
 *
 * 原子性：Node 单进程单线程，同步函数内"检查 + 自增"不会被其它请求插入；
 * 跨进程部署时该预算只对单实例生效（评测固定单实例，已在方案中约束）。
 */
export type ProviderBudgetState = {
  enabled: boolean;
  limit: number;
  used: number;
  remaining: number;
  blocked: number;
};

type BudgetState = {
  limit: number;
  used: number;
  blocked: number;
};

function parseLimit(): number {
  const raw = Number(process.env.LEMO_AI_EVAL_CALL_BUDGET ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

const state: BudgetState = { limit: parseLimit(), used: 0, blocked: 0 };

/** 每次 Provider HTTP 调用前调用；返回 ok=false 时**必须不发出请求**。 */
export function consumeProviderCallBudget(): { ok: boolean; used: number; limit: number } {
  if (state.limit <= 0) return { ok: true, used: state.used, limit: 0 };
  if (state.used >= state.limit) {
    state.blocked += 1;
    return { ok: false, used: state.used, limit: state.limit };
  }
  state.used += 1;
  return { ok: true, used: state.used, limit: state.limit };
}

export function providerBudgetState(): ProviderBudgetState {
  const limit = state.limit;
  return {
    enabled: limit > 0,
    limit,
    used: state.used,
    remaining: limit > 0 ? Math.max(0, limit - state.used) : 0,
    blocked: state.blocked,
  };
}

/** 测试用：重置计数与额度（读当前 env）。 */
export function resetProviderBudget(): void {
  state.limit = parseLimit();
  state.used = 0;
  state.blocked = 0;
}
