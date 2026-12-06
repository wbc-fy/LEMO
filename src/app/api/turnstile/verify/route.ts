import { timingSafeEqual } from "node:crypto";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { NextResponse } from "next/server";

import { rateLimitResponse } from "@/lib/server/rateLimit";

/* 生产实锤（2026-10-24，LESSONS「happy-eyeballs 判死线」条）：web 容器没有 IPv6 出口，而北京 → Cloudflare 的
   IPv4 TCP 握手实测 260–310ms，Node 的 happy-eyeballs 默认只给单个地址 250ms 就判死并
   换下一个 → siteverify 每次 fetch 全部尝试失败（容器内 12/12 ETIMEDOUT，同机把该值放宽
   到 2s 后 0/12 失败）。抛错的 fetch 让本路由变 500，前端把"已通过人机验证"的用户统一
   弹成"请先完成人机验证"，注册整条路被封死。
   这是进程级默认值，只改"多久放弃当前地址去试下一个"，不碰任何业务判定。
   **就放在模块级、不要包成"每次请求 set 完再还原"**：还原式写法在并发下必然互踩（A 的
   还原可能落在 B 的连接中途）。这里赋的是常量，重复 import 幂等，无竞态面。
   代价要说清：它同时放宽了本进程**所有**出站连接的换地址窗口（RSC 拉 PocketBase 也在此列），
   但 PocketBase 走容器网 IPv4 单地址、握手微秒级，压根走不到这条判死线。 */
setDefaultAutoSelectFamilyAttemptTimeout(2000);

const CF_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** PB guard 的内部调用：PB 容器与所有注册共享一个源 IP，不能按 IP 限流。 */
function isTrustedInternal(req: Request): boolean {
  const expected = process.env.LEMO_INTERNAL_SECRET ?? "";
  const got = req.headers.get("x-lemo-internal-key") ?? "";
  if (!expected || !got) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(got, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  /* 浏览器直连仍按 IP 限流；PB→Next 的内部共享 IP 用内部凭证豁免。 */
  if (!isTrustedInternal(req)) {
    const limited = rateLimitResponse(req, "turnstile", 20, 60_000);
    if (limited) return limited;
  }
  /* body 不可解析按"无 token"处理：本路由是 HTTP 边界，坏 JSON 不该抛成 500 */
  let token = "";
  try {
    const body = (await req.json()) as { token?: unknown };
    token = typeof body?.token === "string" ? body.token : "";
  } catch {
    token = "";
  }
  const secret = process.env.TURNSTILE_SECRET;
  const strict = process.env.LEMO_SECURITY_STRICT === "1";

  /* 未配置 = 本地降级放行；但严格模式必须 fail-closed（R-06/R-25）。
     占位符必须当"未配置"而不是"配置错了"：拿假 secret 去 CF 校验永远失败。 */
  if (!secret || secret.startsWith("<")) {
    if (strict) {
      console.error("[turnstile] 严格模式缺少 TURNSTILE_SECRET，拒绝注册校验");
      return NextResponse.json({ ok: false, error: "人机验证未配置" }, { status: 503 });
    }
    if (secret) console.warn("[turnstile] TURNSTILE_SECRET 仍是占位符，本次启动未启用人机校验");
    return NextResponse.json({ ok: true });
  }

  if (!token) {
    return NextResponse.json({ ok: false, error: "缺少验证码" }, { status: 400 });
  }

  /* CF 是不可达的外部依赖：网络失败/超时必须是可识别的 502，不能裸抛成 500——
     500 与 403 在前端共用一条"请先完成人机验证"，等于把服务端故障伪装成用户过错。 */
  let res: Response;
  try {
    res = await fetch(CF_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    const c = (err as { cause?: { code?: string; message?: string; errors?: { code?: string }[] } })
      .cause;
    /* err 本身恒是 "fetch failed"，死因全在 cause 里：跨境被 happy-eyeballs 判死时 cause
       是 AggregateError（code + errors[*].code），本机拒连时只有 message。三路都取，日志才
       能一眼分清"网络不通"与"密钥/token 不对"（2026-10-24 那次 500 就是这么定位的） */
    const detail = [c?.code, ...(c?.errors ?? []).map((e) => e.code), c?.message]
      .filter(Boolean)
      .join(" / ");
    /* 没有 cause 的形态是 AbortSignal.timeout 的 TimeoutError，只能靠 err 自身表达 */
    console.warn(
      `[turnstile] siteverify 不可达：${detail || `${(err as Error).name}: ${(err as Error).message}`}`,
    );
    return NextResponse.json(
      { ok: false, error: "人机验证服务暂时不可达，请稍后重试" },
      { status: 502 },
    );
  }

  /* CF 非 2xx 也可能回 JSON（invalid-input-secret 就是 400），一律先解析再判 success */
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    "error-codes"?: string[];
  };

  if (!data.success) {
    /* error-codes 只落服务端日志、不进响应体（不给探测者区分"secret 错"与"token 过期"的面）：
       invalid-input-secret=密钥配错，already-seen-response=token 被重复使用 */
    console.warn(
      `[turnstile] 校验失败 http=${res.status} error-codes=${(data["error-codes"] ?? []).join(",")}`,
    );
    return NextResponse.json(
      { ok: false, error: "验证码校验失败，请重试" },
      { status: 403 },
    );
  }

  return NextResponse.json({ ok: true, verified: true });
}
