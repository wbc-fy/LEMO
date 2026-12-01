"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Button from "@/components/ui/Button";
import { IconCheckCircle, IconHourglass, IconWarn } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import { safeAuthReturn } from "@/features/auth/safeAuthReturn";
import { pb } from "@/lib/pocketbase";

type VerifyResult = { token: string; state: "ok" | "invalid" | "network"; signedIn?: boolean };

function Checking() {
  return (
    <div className="lm-v31-verify__status" role="status">
      <span className="lm-v31-verify__icon"><IconHourglass size={34} strokeWidth={1.6} /></span>
      <p className="lm-meta">正在确认你的邮箱…</p>
    </div>
  );
}

function VerifyBody() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const target = safeAuthReturn(params.get("returnTo")) ?? safeAuthReturn(params.get("next"));
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const client = pb();
    void client.collection("users").confirmVerification(token).then(
      () => {
        if (active) setResult({ token, state: "ok", signedIn: client.authStore.isValid });
      },
      (error: { status?: number }) => {
        if (!active) return;
        const status = error?.status ?? 0;
        setResult({ token, state: status === 400 || status === 403 || status === 404 ? "invalid" : "network" });
      },
    );
    return () => { active = false; };
  }, [attempt, token]);

  if (token && result?.token !== token) return <Checking />;

  const state = token ? result?.state : "invalid";
  const verified = state === "ok";
  const networkError = state === "network";
  const loginHref = target ? `/login?returnTo=${encodeURIComponent(target)}` : "/login";
  const primaryHref = verified && result?.signedIn ? target ?? "/me" : loginHref;
  const title = verified ? "验证成功" : networkError ? "暂时无法验证邮箱" : "验证链接无效或已过期";
  const description = verified
    ? "你的邮箱已完成验证。"
    : networkError
      ? "暂时无法连接服务。请检查网络后重试。"
      : "链接可能已使用或超过有效期。推广期仍可使用用户名和密码登录。";

  return (
    <div className="lm-v31-verify__status" aria-live="polite">
      <span className={`lm-v31-verify__icon lm-v31-verify__icon--${verified ? "success" : "warning"}`} aria-hidden>
        {verified ? <IconCheckCircle size={36} strokeWidth={1.7} /> : <IconWarn size={34} strokeWidth={1.7} />}
      </span>
      <h1>{title}</h1>
      <p className="lm-meta">{description}</p>
      {networkError ? (
        <Button type="button" block onClick={() => {
          setResult(null);
          setAttempt((n) => n + 1);
        }}>重试验证</Button>
      ) : (
        <Link className="lm-btn lm-btn--primary lm-btn--block" href={primaryHref}>
          {verified && result?.signedIn ? (target ? "继续原任务" : "返回个人中心") : "去登录"}
        </Link>
      )}
      <Link className="lm-btn lm-btn--secondary lm-btn--block" href="/">返回首页</Link>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <>
      <TopBar title="邮箱验证" showBack backHref="/" />
      <section className="lm-page lm-task lm-v31-verify">
        <Suspense fallback={<Checking />}><VerifyBody /></Suspense>
      </section>
    </>
  );
}
