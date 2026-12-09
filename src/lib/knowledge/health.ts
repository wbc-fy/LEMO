import "server-only";

/**
 * 知识服务健康与版本核验（R3）。
 *
 * 为什么需要：`index_version` 只覆盖「模型 revision + 预处理 + 语料」，**不含行为规则版本**
 * （`perm-v2` / `compat-v1`）。也就是说索引相同、行为规则可能不同。因此正式接入必须额外核对
 * `retrieval_config_sha256`，并确认服务确实以 formal + hybrid + 冻结配置运行。
 *
 * 策略：**有界缓存 + 过期重检**，绝不在每轮用户请求里额外打一次 `/healthz`。
 * - 首次使用前必须成功核验一次（fail closed）；
 * - 之后每 `ttlMs`（默认 60s）最多重检一次；
 * - 核验失败立即把缓存标记为不可用，并在 `ttlMs` 内不重复打服务（避免雪崩）。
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

export type HealthVerdict =
  | { ok: true; checkedAt: number; snapshot: HealthSnapshot }
  | {
      ok: false;
      checkedAt: number;
      reason: "unavailable" | "schema_error" | "mode_mismatch" | "engine_mismatch" | "auth_unhealthy" | "config_not_frozen" | "config_mismatch" | "index_mismatch" | "timeout";
      detail?: string;
      snapshot?: HealthSnapshot;
    };

export type HealthChecker = {
  /** 取当前核验结论；命中缓存且未过期时零网络调用 */
  check(signal?: AbortSignal): Promise<HealthVerdict>;
  /** 供测试观察：已发起的真实网络次数 */
  networkCalls(): number;
  /** 使缓存失效（例如连续失败后强制重检） */
  invalidate(): void;
};

export type HealthCheckerOptions = {
  baseUrl: string;
  expectation: KnowledgeServiceExpectation;
  ttlMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

function parseHealth(json: unknown): HealthSnapshot | null {
  if (typeof json !== "object" || json === null) return null;
  const body = json as Record<string, unknown>;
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
): { reason: Exclude<HealthVerdict, { ok: true }>["reason"]; detail?: string } | null {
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

export function createHealthChecker(options: HealthCheckerOptions): HealthChecker {
  const ttlMs = options.ttlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 1500;
  const now = options.now ?? (() => Date.now());
  const fetchImpl = options.fetchImpl ?? fetch;
  let cached: HealthVerdict | null = null;
  let cachedAt = 0;
  let calls = 0;
  /** 并发去重：同一时刻只允许一个在途核验 */
  let inflight: Promise<HealthVerdict> | null = null;

  async function performCheck(signal?: AbortSignal): Promise<HealthVerdict> {
    const checkedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    calls += 1;
    try {
      const response = await fetchImpl(`${options.baseUrl}/healthz`, {
        method: "GET",
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) {
        return { ok: false, checkedAt, reason: "unavailable", detail: `HTTP ${response.status}` };
      }
      const json = (await response.json().catch(() => null)) as unknown;
      const snapshot = parseHealth(json);
      if (!snapshot) return { ok: false, checkedAt, reason: "schema_error" };
      const problem = evaluateHealth(snapshot, options.expectation);
      if (problem) return { ok: false, checkedAt, reason: problem.reason, detail: problem.detail, snapshot };
      return { ok: true, checkedAt, snapshot };
    } catch (error) {
      const reason = controller.signal.aborted && !signal?.aborted ? "timeout" : "unavailable";
      return {
        ok: false,
        checkedAt,
        reason,
        detail: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  return {
    async check(signal) {
      const at = now();
      if (cached && at - cachedAt < ttlMs) return cached;
      if (inflight) return inflight;
      inflight = performCheck(signal).then((verdict) => {
        cached = verdict;
        cachedAt = now();
        inflight = null;
        return verdict;
      });
      return inflight;
    },
    networkCalls: () => calls,
    invalidate() {
      cached = null;
      cachedAt = 0;
    },
  };
}
