"use client";

import { capabilities } from "@/lib/edition/capabilities";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useAuth } from "@/features/auth/useAuth";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { accountAction, checkOwner, openCommunity, type Access } from "@/lib/api/international";

export default function CommunityGate({ manage }: { manage: boolean }) {
  const { user, ready, isLoggedIn } = useAuth();
  return <>
    <TopBar title={manage ? "跨站数据授权" : "访问确认"} showBack backHref={manage ? "/me/privacy" : "/me/settings"} />
    <div className="lm-page">
      <div className="lm-community-gate lm-col lm-col--loose">
        {!ready ? <p role="status">正在确认账号…</p> : !user || !isLoggedIn ?
          <LoginPrompt title="使用现有乐模账号登录" /> :
          <>
            <p className="lm-meta">当前乐模号 @{user.handle}</p>
            <AccountCommunity key={user.id} owner={user.id} manage={manage} />
          </>}
      </div>
    </div>
  </>;
}

function AccountCommunity({ owner, manage }: { owner: string; manage: boolean }) {
  const [access, setAccess] = useState<Access>();
  // 风险确认只对当前账号本次访问有效，与长期的数据授权分开处理。
  const [confirmed, setConfirmed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);

  const invalidate = useCallback((message: string) => {
    generation.current++;
    setLeaving(false);
    setConfirmed(false);
    setAccess(undefined);
    setError(message);
    setBusy(false);
  }, []);

  const load = useCallback(async (action: "status" | "issue" | "accept" | "revoke") => {
    const n = ++generation.current;
    setBusy(true);
    setLeaving(false);
    setError("");
    try {
      if (action === "revoke") {
        await accountAction(owner, "revoke");
        if (n === generation.current) {
          setRevoked(true);
          setLeaving(false);
          setAccess(undefined);
          if (typeof BroadcastChannel !== "function") return;
          const channel = new BroadcastChannel("lemo.community.revoke");
          channel.postMessage(owner);
          channel.close();
        }
        return;
      }
      if (action === "status") {
        setConfirmed(false);
        const state = await accountAction<Access>(owner, "status");
        if (n === generation.current) setAccess(state);
        return;
      }
      if (manage || !access?.notice || access.reason) return;
      if (action === "issue" ? !access.accepted : !confirmed || access.accepted) return;
      await openCommunity(owner, access, action === "accept", () => n === generation.current);
      if (n === generation.current) setLeaving(true);
    } catch {
      if (n === generation.current) setError("操作未完成，请检查网络后重试");
    } finally {
      if (n === generation.current) setBusy(false);
    }
  }, [owner, manage, access, confirmed]);

  useEffect(() => {
    // 打开入口时仅向本站查询授权，切换账号时由父组件按账号重新挂载。
    void load("status");
    const check = (event: Event) => {
      if (event instanceof PageTransitionEvent && event.persisted) {
        window.location.replace("/me/settings");
        return;
      }
      try { checkOwner(owner); }
      catch { invalidate("账号已切换，请重新进入"); }
    };
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("lemo.community.revoke") : null;
    if (channel) channel.onmessage = e => { if (e.data === owner) invalidate("已撤回社区授权"); };
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", check);
    return () => {
      generation.current++;
      channel?.close();
      window.removeEventListener("storage", check);
      window.removeEventListener("pageshow", check);
    };
  }, [owner, invalidate]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => invalidate("跳转未完成，请检查网络后重试"), 15000);
    return () => window.clearTimeout(timer);
  }, [leaving, invalidate]);

  const notice = access?.notice;
  return <>
    {(manage || busy || error || revoked || !notice || access?.reason || confirmed) && <div className="lm-row--between">
      <Link className="lm-btn lm-btn--secondary" href="/me/settings" replace>返回设置</Link>
      {!manage && access?.active && <Link className="lm-btn lm-btn--soft" prefetch={false} href="/community?manage=1">管理授权</Link>}
    </div>}
    <section className="lm-card lm-card--pad lm-col lm-col--loose">
      {leaving ? <p role="status">正在进入 lemo67.net…</p> : busy ? <p role="status">正在确认社区权限…</p> : revoked ?
        <p role="status">授权已撤回。原展柜和国内账号不受影响。已有社区资料可从帮助中心申请处理。</p> :
        error ? <><p role="alert">{error}</p><Button onClick={() => void load("status")}>重试</Button></> :
        !notice ? <p>社区暂未开放。</p> :
          !manage && !confirmed && !access.reason ? <>
            <h2>即将离开本站</h2>
            <p>你将前往 <strong>lemo67.net</strong>。访问该网站存在风险，请确认是否继续。</p>
            {capabilities.showSharedServiceNotice ?
              <p>两站均由 {notice.recipient} 运营。请谨慎辨别用户言论、外部链接和私下交易，勿泄露密码或验证码，谨防转账诈骗。</p> :
              <p>该网站用户的个人言论、分享的外部链接和私下交易与本站无关。请勿泄露密码或验证码，谨防陌生人诱导转账。</p>}
            <p>两站共用乐模账号和展柜服务。取消后将留在本站。</p>
            <Button block onClick={() => access.accepted ? void load("issue") : setConfirmed(true)}>我已了解风险，继续</Button>
            <Link href="/me/settings" replace className="lm-btn lm-btn--secondary">取消，留在本站</Link>
          </> : <>
          <h2>使用同一个账号，加入社区</h2>
          <p>将在 lemo67.net 打开完整的乐模网站，继续用原账号浏览作品、管理展柜和投稿，也可以参与论坛、评论和私信。展柜、私人备注、手机号和密码继续由国内服务保存。</p>
          {capabilities.showSharedServiceNotice ? <>
            <p>为识别账号、展示作品、提供互动和维护安全，{notice.recipient} 将在{notice.region}接收、存储和处理你的社区编号、必要权限、公开资料（乐模号、昵称、头像信息和简介）、互动对象编号、访问 IP 和日志。</p>
            <p>你在国际站提交的帖子、评论、私信、举报、改件和附件将由国际站处理。公开发布的作品和评论可被其他人查看。国内原有的帖子、评论和私信保留在国内，不迁入国际站。</p>
          </> :
            <p>为识别你的社区身份、展示讨论和管理安全，{notice.recipient} 将在{notice.region}接收、存储并处理社区专用编号、必要权限、互动对象编号、访问 IP 和日志，以及你在社区提交的帖子、评论、私信和举报。社区帖子和新评论审核后对社区成员可见。lemo67.net 会向国内服务读取账号、展柜等原站数据，向已授权用户展示互动所需的原站公开资料。仅在你主动查看历史私信时，浏览器才向国内服务读取本人可见的旧对话。</p>}
          <p className="lm-meta">接收方联系方式为 {notice.contact}。查阅、更正、删除等权利可通过以下方式申请。{notice.rights}</p>
          <p className="lm-meta">服务地址为 {notice.origin}，说明版本为 {notice.version}。可在设置的「隐私与账号」中撤回授权，拒绝或撤回不影响原站使用。</p>
          {access?.reason ? <Link href="/me/privacy" className="lm-btn lm-btn--soft">{access.reason}</Link> :
            manage ? <p>{access?.accepted ? "已同意当前版本" : "尚未同意当前版本"}</p> :
            <Button block onClick={() => void load("accept")}>单独同意上述数据出境并继续</Button>}
          {!manage && <Link href="/me/settings" replace className="lm-btn lm-btn--secondary">暂不同意，返回设置</Link>}
        </>}
      {!leaving && !busy && access?.active && (manage || access.reason || confirmed) && <Button variant="danger" onClick={async () => {
        if (await confirmAction("撤回社区授权", "将结束全部社区会话。国内账号和展柜仍可使用。"))
          await load("revoke");
      }}>撤回社区授权</Button>}
    </section>
  </>;
}
