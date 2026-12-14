import "server-only";

import { BodyTooLargeError, discardBody, readBodyWithBudget } from "./http";

/**
 * 知识服务健康与版本核验（R3 + S2 整改）。
 *
 * 为什么需要：`index_version` 只覆盖「模型 revision + 预处理 + 语料」，**不含行为规则版本**
 * （`perm-v2` / `compat-v1`）。索引相同、行为规则可能不同，因此正式接入必须额外核对
 * `retrieval_config_sha256`，并确认服务确实以 formal + hybrid + 冻结配置运行。
 *
 * S2 语义（共享核验）：
 * - **共享检查不绑定任何调用方的取消信号**：内部只用自身的超时 controller；
 * - **每个调用方独立取消**：调用方 signal 触发时，它自己拿到 `aborted`，不再等待；
 * - **用户取消不污染缓存**：共享结果照常写缓存（那是真实结论），取消方不写任何东西；
 * - **已取消的调用方拿不到可用结果**：返回 `ok:false, reason:"aborted"`；
 * - **invalidate 后旧的在途结果不再写回**：用世代计数器丢弃过期写入；
 * - **非 200 立即释放响应体**；
 * - 响应体读取复用 `http.ts` 的有界实现（不重复实现超时/超限逻辑）。
 */

export type KnowledgeServiceExpectation = {
  /** 预期配置指纹（Hybrid v4：fbcaa872…） */
  configSha256: string;
  /** 预期索引版本 */
  indexVersion: string;
  /** 预期引擎 */
  engine: string;
};

export type HealthSnapshot = {
  status: "ok" | "degraded";
  mode?: string;
  indexVersion?: string;
  engine?: string;
  configSha256?: string;
  configFrozen?: boolean;
  authHealth?: string;
};

export type HealthFailureReason =
  | "invalidated"
  | "unavailable"
  | "schema_error"
  | "mode_mismatch"
  | "engine_mismatch"
  | "auth_unhealthy"
  | "config_not_frozen"
  | "config_mismatch"
  | "index_mismatch"
  | "timeout"
  | "aborted"
  | "body_too_large";

export type HealthVerdict =
  | { ok: true; checkedAt: number; snapshot: HealthSnapshot; cached?: boolean; networkCalls?: number }
  | {
      ok: false;
      checkedAt: number;
      reason: HealthFailureReason;
      detail?: string;
      snapshot?: HealthSnapshot;
      cached?: boolean;
      networkCalls?: number;
    };

export type HealthChecker = {
  check(signal?: AbortSignal): Promise<HealthVerdict>;
  networkCalls(): number;
  /** 使缓存失效；`cooldownMs` > 0 时进入有界冷却（失败驱动场景使用） */
  invalidate(options?: { cooldownMs?: number }): void;
};

export type HealthCheckerOptions = {
  baseUrl: string;
  expectation: KnowledgeServiceExpectation;
  ttlMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /**
   * 读 healthz 的哪一段：primary=顶层（旧行为）；secondary=优先读 `secondary` 对象。
   * 同一个进程双库时 models 库的索引身份只出现在 `secondary` 里；
   * 第二库如果是独立进程（顶层即 models），自动回落到顶层，两种部署都兼容。
   */
  target?: "primary" | "secondary";
};

/** 归一化后的健康快照（顶层与 secondary 对象共用同一套字段名）。 */
function parseHealth(json: unknown, target: "primary" | "secondary" = "primary"): HealthSnapshot | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const root = json as Record<string, unknown>;
  const nested = root.secondary;
  const body =
    target === "secondary" && typeof nested === "object" && nested !== null && !Array.isArray(nested)
      ? (nested as Record<string, unknown>)
      : root;
  if (body.status !== "ok" && body.status !== "degraded") return null;
  const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
  const bool = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : undefined);
  return {
    status: body.status,
    mode: str(body.mode),
    indexVersion: str(body.index_version),
    engine: str(body.retrieval_engine),
    configSha256: str(body.retrieval_config_sha256),
    configFrozen: bool(body.retrieval_config_frozen),
    authHealth: str(body.auth_health),
  };
}

/** 逐项核对正式服务应有的状态；返回 null 表示通过。 */
export function evaluateHealth(
  snapshot: HealthSnapshot,
  expectation: KnowledgeServiceExpectation,
): { reason: HealthFailureReason; detail?: string } | null {
  if (snapshot.status !== "ok") return { reason: "unavailable", detail: `status=${snapshot.status}` };
  if (snapshot.mode !== "formal") return { reason: "mode_mismatch", detail: `mode=${snapshot.mode}` };
  if (snapshot.authHealth !== "ok") return { reason: "auth_unhealthy", detail: `auth_health=${snapshot.authHealth}` };
  if (snapshot.engine !== expectation.engine) {
    return { reason: "engine_mismatch", detail: `engine=${snapshot.engine}` };
  }
  if (snapshot.configFrozen !== true) return { reason: "config_not_frozen" };
  if (snapshot.configSha256 !== expectation.configSha256) {
    return { reason: "config_mismatch", detail: `config=${snapshot.configSha256}` };
  }
  if (snapshot.indexVersion !== expectation.indexVersion) {
    return { reason: "index_mismatch", detail: `index=${snapshot.indexVersion}` };
  }
  return null;
}

const ABORTED: HealthVerdict = { ok: false, checkedAt: 0, reason: "aborted" };

/** 让"调用方取消"立刻返回，而不是继续等共享检查。 */
function raceWithSignal(promise: Promise<HealthVerdict>, signal?: AbortSignal): Promise<HealthVerdict> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise<HealthVerdict>((resolve) => {
    const onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    void promise.then(
      (verdict) => {
        signal.removeEventListener("abort", onAbort);
        resolve(verdict);
      },
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve({ ok: false, checkedAt: 0, reason: "unavailable" });
      },
    );
  });
}

export function createHealthChecker(options: HealthCheckerOptions): HealthChecker {
  const ttlMs = options.ttlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 1500;
  const now = options.now ?? (() => Date.now());
  const fetchImpl = options.fetchImpl ?? fetch;
  let cached: HealthVerdict | null = null;
  let cachedAt = 0;
  let calls = 0;
  /** 世代：invalidate 递增；在途检查发现世代变了就不写回缓存 */
  let generation = 0;
  let inflight: Promise<HealthVerdict> | null = null;
  let inflightGeneration = -1;
  /** R5：失效后的有界冷却，避免连续 503/版本不符反复 invalidate 绕过 TTL */
  let cooldownUntil = 0;
  let lastFailure: HealthVerdict | null = null;

  async function performCheck(): Promise<HealthVerdict> {
    const checkedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    calls += 1;
    try {
      const response = await fetchImpl(`${options.baseUrl}/healthz`, {
        method: "GET",
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) {
        discardBody(response); // 非 200 立即释放
        return { ok: false, checkedAt, reason: "unavailable", detail: `HTTP ${response.status}` };
      }
      let text: string;
      try {
        text = await readBodyWithBudget(response, { signal: controller.signal });
      } catch (error) {
        if (error instanceof BodyTooLargeError) {
          return { ok: false, checkedAt, reason: "body_too_large" };
        }
        throw error;
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, checkedAt, reason: "schema_error", detail: "健康响应不是合法 JSON" };
      }
      const snapshot = parseHealth(json, options.target ?? "primary");
      if (!snapshot) return { ok: false, checkedAt, reason: "schema_error" };
      const problem = evaluateHealth(snapshot, options.expectation);
      if (problem) return { ok: false, checkedAt, reason: problem.reason, detail: problem.detail, snapshot };
      return { ok: true, checkedAt, snapshot };
    } catch (error) {
      const timedOut = controller.signal.aborted;
      return {
        ok: false,
        checkedAt,
        reason: timedOut ? "timeout" : "unavailable",
        detail: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async check(signal) {
      if (signal?.aborted) return ABORTED;

      const at = now();
      // 冷却期：不再打服务，直接复用上次失败结论（有界，不雪崩）
      if (at < cooldownUntil && lastFailure) {
        return raceWithSignal(Promise.resolve({ ...lastFailure, cached: true, networkCalls: 0 }), signal);
      }
      if (cached && at - cachedAt < ttlMs) {
        return raceWithSignal(Promise.resolve({ ...cached, cached: true, networkCalls: 0 }), signal);
      }

      let started = false;
      if (!inflight || inflightGeneration !== generation) {
        started = true;
        const current = generation;
        inflightGeneration = current;
        const task = performCheck().then((verdict) => {
          // T1：旧世代不得写回缓存
          if (generation === current) {
            cached = verdict;
            cachedAt = now();
            lastFailure = verdict.ok ? null : verdict;
          }
          // T1：旧世代也不得清除新世代的 inflight（否则会重复发请求）
          if (inflight === task) {
            inflight = null;
            inflightGeneration = -1;
          }
          return verdict;
        });
        inflight = task;
      }
      // 共享检查**不绑定**调用方 signal；只在等待侧做各自取消
      const startedGeneration = generation;
      const verdict = await raceWithSignal(inflight, signal);
      // R5：等待期间发生过 invalidate → 旧结果不得作为有效核验交给调用方
      if (generation !== startedGeneration) {
        return { ok: false, checkedAt: now(), reason: "invalidated", cached: false, networkCalls: 0 };
      }
      return { ...verdict, cached: false, networkCalls: started ? 1 : 0 };
    },
    networkCalls: () => calls,
    invalidate(options) {
      generation += 1;
      cached = null;
      cachedAt = 0;
      inflight = null;
      inflightGeneration = -1;
      const cooldown = Math.max(0, Math.min(options?.cooldownMs ?? 0, ttlMs));
      if (cooldown > 0) {
        // 有界冷却：这段时间内不重复打服务，避免"检索失败 → 立即重检"风暴
        cooldownUntil = now() + cooldown;
        lastFailure = { ok: false, checkedAt: now(), reason: "invalidated" };
      } else {
        cooldownUntil = 0;
        lastFailure = null;
      }
    },
  };
}
