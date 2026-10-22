import { NextResponse } from "next/server";

const CF_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function POST(req: Request) {
  /* body 不可解析按"无 token"处理：本路由是 HTTP 边界，坏 JSON 不该抛成 500 */
  let token = "";
  try {
    const body = (await req.json()) as { token?: unknown };
    token = typeof body?.token === "string" ? body.token : "";
  } catch {
    token = "";
  }
  const secret = process.env.TURNSTILE_SECRET;

  /* 未配置 = 降级放行（本地开发、以及 .env.production.example 的 <…> 占位符原样
     留在 .env 的情况）。占位符必须当"未配置"而不是"配置错了"：拿假 secret 去 CF
     校验永远失败，等于把全站登录/注册/发帖一起锁死。 */
  if (!secret || secret.startsWith("<")) {
    if (secret) console.warn("[turnstile] TURNSTILE_SECRET 仍是占位符，本次启动未启用人机校验");
    return NextResponse.json({ ok: true });
  }

  if (!token) {
    return NextResponse.json({ ok: false, error: "缺少验证码" }, { status: 400 });
  }

  const res = await fetch(CF_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, response: token }),
  });

  const data = await res.json();

  if (!data.success) {
    return NextResponse.json(
      { ok: false, error: "验证码校验失败，请重试" },
      { status: 403 },
    );
  }

  return NextResponse.json({ ok: true });
}
