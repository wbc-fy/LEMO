"use client";

import { usePathname } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { useCommunitySession } from "./useCommunitySession";
import { domesticUrl } from "@/lib/edition/session";
import Button from "@/components/ui/Button";

export default function InternationalSite({ children }: { children: ReactNode }) {
  const { view, verify } = useCommunitySession();
  const path = usePathname();
  // 游客保留原站的公开浏览权限。登录与注册仍从国内账号入口完成。
  const guest = view.phase === "expired" || view.phase === "offline";
  const renderSite = path !== "/login" && (view.session || guest);
  return <>
    <p role="status" className="lm-community__checking">正在确认乐模账号…</p>
    {renderSite ? <Fragment key={view.session ? view.session.subject + ":" + view.session.admin : "guest"}>{children}</Fragment> :
      <main className="lm-page">
        <section className="lm-card lm-col lm-col--loose lm-international-login">
          <h1 className="lm-title">乐模账号</h1>
          {view.phase === "checking" ? <p role="status">正在确认乐模账号…</p> :
            view.phase === "offline" ? <>
              <p role="alert">暂时无法核对账号，请检查网络后重试。</p>
              <Button onClick={() => void verify()}>重试</Button>
            </> : <>
              <p>{view.phase === "failed" ? "切换未完成，请返回原站确认。" : "使用原来的乐模账号，继续浏览作品、管理展柜和参与讨论。"}</p>
              <a className="lm-btn lm-btn--primary" href={domesticUrl("/community")}>使用乐模账号进入</a>
            </>}
          {view.phase !== "checking" && <a className="lm-btn lm-btn--secondary" href={domesticUrl("/me")}>返回原站</a>}
        </section>
      </main>}
  </>;
}
