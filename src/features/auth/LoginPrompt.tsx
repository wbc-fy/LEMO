"use client";

/**
 * 登录引导面板（批次2）——远程登出态下替代"我的/展柜"等需身份的内容。
 * 纯展示组件：一个上锁提示 + 跳转 /login 的按钮（用 lm-btn 类直接渲染 Link，
 * 避免 <a> 套 <button> 的非法嵌套，与 FollowButton 同法）。
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { IconLock } from "@/components/ui/Icons";

export default function LoginPrompt({ title = "登录后查看" }: { title?: string }) {
  /* B3：带上当前页作 returnTo，登录成功回原任务（投稿页发起→回投稿页）。
     effect 里读 window 防 SSR/CSR href 不一致水合报错。 */
  const [href, setHref] = useState("/login");
  useEffect(() => {
    setHref(`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, []);
  return (
    <section
      className="lm-panel lm-col"
      style={{ gap: 12, padding: 32, alignItems: "center", textAlign: "center" }}
    >
      <IconLock size={40} strokeWidth={1.5} style={{ color: "var(--lemo-text-muted)" }} />
      <h2 style={{ fontSize: 18, fontWeight: 700 }}>{title}</h2>
      <p className="lm-meta">登录或注册，同步你的展柜、笔记与收藏到账号</p>
      <Link
        href={href}
        className="lm-btn lm-btn--primary lm-btn--block"
        style={{ maxWidth: 240 }}
      >
        去登录 / 注册
      </Link>
    </section>
  );
}
