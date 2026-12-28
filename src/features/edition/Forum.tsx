"use client";

import { useAuth } from "@/features/auth/useAuth";
import CommunityBoard from "./CommunityBoard";
import { communitySubject, domesticUrl, internationalCall } from "@/lib/edition/session";

export default function Forum() {
  const { user, ready } = useAuth();
  const subject = communitySubject();
  if (!ready) return <p role="status">正在确认乐模账号…</p>;
  if (!user || !subject) return <section className="lm-panel lm-col lm-col--loose lm-international-login">
    <h2 className="lm-section-title">登录后参与论坛讨论</h2>
    <a className="lm-btn lm-btn--primary" href={domesticUrl("/community")}>使用乐模账号进入</a>
  </section>;
  return <CommunityBoard session={{ subject, admin: !!user.isAdmin }} request={internationalCall} />;
}
