"use client";

/**
 * 邮箱验证确认页（路由 /verify?token=…，批次6①）
 * 验证邮件中的「验证邮箱地址」链接指向本页（模板由迁移 1792528007 定制，
 * {APP_URL} 发信时解析自 settings.meta.appURL——setup.mjs 按 env APP_URL 注入）。
 *
 * 流程：读 token → pb confirmVerification → 三态渲染：
 *   checking（确认中，沙漏）/ ok（成功圆勾，引导登录；若服务端顺带签发了会话则直接进 /me）
 *   / fail（链接无效或已过期 → 引导登录页重发验证邮件）。
 * token 一次性有效（PB 语义），重复打开已用过的链接落 fail 态属预期。
 * useSearchParams 必须包在 Suspense 边界内（Next 15 客户端页静态渲染约束，publish 页先例）。
 */
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@/components/ui/Button";
import { IconCheckCircle, IconHourglass, IconWarn } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import { pb } from "@/lib/pocketbase";

type VerifyState = "checking" | "ok" | "fail";

function VerifyBody() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<VerifyState>("checking");
  /* confirmVerification 成功且服务端签发了会话 → authStore 已有登录态，可直接进 /me */
  const [autoLoggedIn, setAutoLoggedIn] = useState(false);

  useEffect(() => {
    if (!token) {
      setState("fail");
      return;
    }
    let alive = true;
    pb()
      .collection("users")
      .confirmVerification(token)
      .then(() => {
        if (!alive) return;
        setAutoLoggedIn(pb().authStore.isValid);
        setState("ok");
      })
      .catch(() => {
        if (alive) setState("fail");
      });
    return () => {
      alive = false;
    };
  }, [token]);

  if (state === "checking") {
    return (
      <div className="lm-col" style={{ gap: 12, textAlign: "center" }}>
        <IconHourglass size={36} strokeWidth={1.6} style={{ color: "var(--lemo-text-muted)" }} />
        <p className="lm-meta">正在确认你的邮箱…</p>
      </div>
    );
  }

  if (state === "ok") {
    return (
      <div className="lm-col" style={{ gap: 14, textAlign: "center" }}>
        <IconCheckCircle size={40} strokeWidth={1.6} style={{ color: "var(--lemo-success)" }} />
        <h1 style={{ fontSize: 18, fontWeight: 700 }}>邮箱验证成功</h1>
        <p className="lm-meta" style={{ lineHeight: 1.8 }}>
          {autoLoggedIn
            ? "已自动登录，直接进入乐模吧。"
            : "现在可以用注册时的邮箱和密码登录了。"}
        </p>
        {autoLoggedIn ? (
          <Button block onClick={() => router.push("/me")}>
            进入「我的」
          </Button>
        ) : (
          <Link href="/login">
            <Button block>去登录</Button>
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="lm-col" style={{ gap: 14, textAlign: "center" }}>
      <IconWarn size={40} strokeWidth={1.6} style={{ color: "var(--lemo-warning)" }} />
      <h1 style={{ fontSize: 18, fontWeight: 700 }}>链接无效或已过期</h1>
      <p className="lm-meta" style={{ lineHeight: 1.8 }}>
        验证链接是一次性的，可能已被使用或超过有效期。
        <br />
        可以到登录页点击「邮箱未验证？重发验证邮件」重新获取。
      </p>
      <Link href="/login">
        <Button block>去登录页</Button>
      </Link>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <>
      <TopBar title="邮箱验证" showBack backHref="/" />
      <div className="lm-page" style={{ maxWidth: 420 }}>
        <section className="lm-panel lm-col" style={{ gap: 18, padding: 24 }}>
          <Suspense
            fallback={
              <div className="lm-col" style={{ gap: 12, textAlign: "center" }}>
                <IconHourglass size={36} strokeWidth={1.6} style={{ color: "var(--lemo-text-muted)" }} />
                <p className="lm-meta">正在确认你的邮箱…</p>
              </div>
            }
          >
            <VerifyBody />
          </Suspense>
        </section>
      </div>
    </>
  );
}
