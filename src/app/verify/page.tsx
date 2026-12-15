"use client";

/**
 * 邮箱验证（指南 32，路由 /verify?token=…）
 *
 * 版式：简洁顶栏 → 居中状态图标 + 标题 + 说明 → 单个主 CTA + 辅助返回。
 * 四态分开（指南要求「确认、成功、过期和网络异常应分开」）：
 * - checking：确认中不显示成功
 * - ok：验证成功 → 返回个人中心 / 返回首页
 * - expired / invalid：链接一次性、可能已使用或被截断；提供重发入口
 * - network：失败可重试，不冒充已过期
 *
 * 安全：页面**不渲染 token**（只把 token 交给 SDK 一次），避免出现在地址栏截图/分享里。
 * 状态判定与文案在 authFlow.ts（纯函数，带单测）。
 */
import { requestText } from "@/components/ui/ActionDialog";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Button from "@/components/ui/Button";
import { IconCheckCircle, IconHourglass, IconWarn } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import { resolveVerifyOutcome, verifyCopy, verifyStateFor, type VerifyState } from "@/features/auth/authFlow";
import { pb } from "@/lib/pocketbase";

function VerifyBody() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<VerifyState>(() => verifyStateFor(Boolean(token)));
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState("");
  const [resendFailed, setResendFailed] = useState(false);

  const confirm = useCallback(() => {
    if (!token) {
      setState("invalid");
      return;
    }
    setState("checking");
    let alive = true;
    pb()
      .collection("users")
      .confirmVerification(token)
      .then(() => {
        if (alive) setState("ok");
      })
      .catch((err) => {
        if (alive) setState(resolveVerifyOutcome(err));
      });
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => confirm(), [confirm]);

  /* 重发验证邮件：需要邮箱；后端没配 SMTP 时如实说明（不假装已发送） */
  const resend = async () => {
    const email = await requestText({
      title: "重发验证邮件", action: "发送邮件", field: "注册邮箱",
      message: "请输入注册时填写的邮箱。",
    });
    if (!email?.trim()) return;
    setResendBusy(true);
    setResendFailed(false);
    setResendMsg("");
    try {
      await pb().collection("users").requestVerification(email.trim());
      setResendMsg("如果该邮箱已注册，新的验证邮件会在几分钟内送达。");
    } catch {
      setResendFailed(true);
      setResendMsg("当前环境未开通邮件发送，请联系管理员。");
    } finally {
      setResendBusy(false);
    }
  };

  const copy = verifyCopy(state);
  const icon =
    state === "ok" ? (
      <IconCheckCircle size={44} strokeWidth={1.6} style={{ color: "var(--lemo-success)" }} />
    ) : state === "checking" ? (
      <IconHourglass size={44} strokeWidth={1.6} style={{ color: "var(--lemo-text-muted)" }} />
    ) : (
      <IconWarn size={44} strokeWidth={1.6} style={{ color: "var(--lemo-warning)" }} />
    );

  return (
    <section className="lm-verify">
      <span className="lm-verify__icon" aria-hidden>
        {icon}
      </span>
      <h1 className="lm-verify__title">{copy.title}</h1>
      <p className="lm-verify__desc">{copy.desc}</p>

      {copy.primary && copy.primaryHref ? (
        <Link href={copy.primaryHref} className="lm-btn lm-btn--primary lm-verify__primary">
          {copy.primary}
        </Link>
      ) : null}

      {copy.canRetry ? (
        <Button block onClick={() => confirm()}>
          重试
        </Button>
      ) : null}

      {copy.canResend ? (
        <Button variant="soft" block loading={resendBusy} onClick={() => void resend()}>
          重发验证邮件
        </Button>
      ) : null}

      {resendMsg ? (
        <span className={resendFailed ? "lm-field__error" : "lm-meta"} role={resendFailed ? "alert" : "status"}>
          {resendMsg}
        </span>
      ) : null}

      <Link href={copy.secondaryHref} className="lm-verify__secondary">
        {copy.secondary}
      </Link>
    </section>
  );
}

export default function VerifyPage() {
  return (
    <>
      <TopBar title="邮箱验证" showBack backHref="/" />
      <div className="lm-page lm-verify-page">
        <Suspense
          fallback={
            <section className="lm-verify">
              <span className="lm-verify__icon" aria-hidden>
                <IconHourglass size={44} strokeWidth={1.6} style={{ color: "var(--lemo-text-muted)" }} />
              </span>
              <h1 className="lm-verify__title">正在确认你的邮箱</h1>
              <p className="lm-verify__desc">请稍候，不要关闭页面。</p>
            </section>
          }
        >
          <VerifyBody />
        </Suspense>
      </div>
    </>
  );
}
