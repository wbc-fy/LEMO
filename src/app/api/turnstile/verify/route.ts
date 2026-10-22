import { NextResponse } from "next/server";

const CF_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function POST(req: Request) {
  const { token } = await req.json();
  const secret = process.env.TURNSTILE_SECRET;

  if (!secret) {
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
