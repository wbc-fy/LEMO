/**
 * 服务端轻量限流（R-06）。
 *
 * PocketBase 的 rateLimits 负责「浏览器直连 PB」的 /api/*；本文件负责 Next 路由
 * （/api/agent、/api/mod-parts、/api/turnstile）这一层。当前部署是单 Next 实例，
 * 进程内固定窗口足够；若未来多副本，需换成 Redis/PB 账本（本文件接口不变）。
 *
 * 关键约束：
 *   - 失败即限流：取不到 IP 时用 "unknown" 桶，宁可全局限也不放行；
 *   - key 同时包含 scope/身份/IP，避免一个路由把另一个路由的额度吃光；
 *   - 429 必须带 Retry-After，客户端能区分“稍后再试”与业务错误。
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 20_000;

function prune(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  /* 极端随机 key 攻击下仍保持有界；清空会短暂放宽，但不会让进程内存无界。 */
  if (buckets.size > MAX_KEYS) buckets.clear();
}

export type LimitResult = { ok: true } | { ok: false; retryAfter: number };

/** 固定窗口计数。key 由调用方保证包含 scope + 身份/IP。 */
export function hitRateLimit(key: string, limit: number, windowMs: number): LimitResult {
  const now = Date.now();
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeWindow = Math.max(1000, Math.floor(windowMs));
  if (buckets.size > MAX_KEYS) prune(now);
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + safeWindow };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (bucket.count > safeLimit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { ok: true };
}

/** 取客户端 IP：Caddy 把真实对端追加在 X-Forwarded-For 最右端。 */
export function requestIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for") ?? "";
  const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length) return parts[parts.length - 1]!;
  const real = (req.headers.get("x-real-ip") ?? "").trim();
  return real || "unknown";
}

/** 路由入口用：返回 429 Response 或 null（null = 放行）。 */
export function rateLimitResponse(
  req: Request,
  scope: string,
  limit: number,
  windowMs: number,
  identity?: string,
): Response | null {
  const who = identity?.trim() || requestIp(req);
  const result = hitRateLimit(`${scope}:${who}`, limit, windowMs);
  if (result.ok) return null;
  return new Response(
    JSON.stringify({ ok: false, error: "请求过于频繁，请稍后再试" }),
    {
      status: 429,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Retry-After": String(result.retryAfter),
        "Cache-Control": "no-store",
      },
    },
  );
}
