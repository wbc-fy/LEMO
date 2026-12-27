"use client";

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
    <TopBar title={manage ? "国际社区数据授权" : "乐模国际版"} showBack backHref="/me" />
    <div className="lm-page">
      <div className="lm-community-gate lm-col lm-col--loose">
        {!ready ? <p role="status">正在确认账号…</p> : !user || !isLoggedIn ?
          <LoginPrompt title="使用现有乐模账号登录" /> :
          <AccountCommunity key={user.id} owner={user.id} manage={manage} />}
      </div>
    </div>
  </>;
}

function AccountCommunity({ owner, manage }: { owner: string; manage: boolean }) {
  const [access, setAccess] = useState<Access>();
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);

  const invalidate = useCallback((message: string) => {
    generation.current++;
    setLeaving(false);
    setAccess(undefined);
    setError(message);
    setBusy(false);
  }, []);

  const load = useCallback(async (action: "enter" | "accept" | "revoke") => {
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
      const state = action === "accept" ? access : await accountAction<Access>(owner, "status");
      if (n !== generation.current || !state) return;
      setAccess(state);
      if (manage || !state.notice || state.reason || (!state.accepted && action !== "accept")) return;
      await openCommunity(owner, state, action === "accept", () => n === generation.current);
      if (n === generation.current) setLeaving(true);
    } catch {
      if (n === generation.current) setError("操作未完成，请检查网络后重试");
    } finally {
      if (n === generation.current) setBusy(false);
    }
  }, [owner, manage, access]);

  useEffect(() => {
    // 只在实际打开入口时换票。切换账号时由父组件按账号重新挂载。
    void load("enter");
    const check = (event: Event) => {
      if (event instanceof PageTransitionEvent && event.persisted) {
        window.location.replace("/me");
        return;
      }
      try { checkOwner(owner); }
      catch { invalidate("账号已切换，请重新进入"); }
    };
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("lemo.community.revoke") : null;
    if (channel) channel.onmessage = e => { if (e.data === owner) invalidate("已撤回国际社区授权"); };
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
    <div className="lm-row--between">
      <Link className="lm-btn lm-btn--secondary" href="/me" replace>返回国内版</Link>
      {!manage && access?.active && <Link className="lm-btn lm-btn--soft" prefetch={false} href="/community?manage=1">管理授权</Link>}
    </div>
    <section className="lm-card lm-card--pad lm-col lm-col--loose">
      {leaving ? <p role="status">正在进入 lemo67.net…</p> : busy ? <p role="status">正在确认国际社区权限…</p> : revoked ?
        <p role="status">授权已撤回。原展柜和国内账号不受影响。已有社区资料可从帮助中心申请处理。</p> :
        error ? <><p role="alert">{error}</p><Button onClick={() => void load("enter")}>重试</Button></> :
        !notice ? <p>国际社区暂未开放。</p> : <>
          <h2>使用同一个账号，加入国际社区</h2>
          <p>将在 lemo67.net 打开完整的乐模网站，继续用原账号浏览作品、管理展柜和投稿，也可以参与论坛、评论和私信。展柜、私人备注、手机号和密码继续由国内服务保存。</p>
          <p>为识别你的社区身份、展示讨论和管理安全，{notice.recipient} 将在{notice.region}接收、存储并处理社区专用编号、必要权限、互动对象编号、访问 IP 和日志，以及你在社区提交的帖子、评论、私信和举报。社区帖子和新评论审核后对社区成员可见。国际版网页会向国内服务读取账号、展柜等原站数据，向已授权用户展示互动所需的原站公开资料。仅在你主动查看历史私信时，浏览器才向国内服务读取本人可见的旧对话。</p>
          <p className="lm-meta">接收方联系方式为 {notice.contact}。查阅、更正、删除等权利可通过以下方式申请。{notice.rights}</p>
          <p className="lm-meta">服务地址为 {notice.origin}，说明版本为 {notice.version}。可在设置中撤回授权，拒绝或撤回不影响国内版使用。</p>
          {access?.reason ? <Link href="/me/privacy" className="lm-btn lm-btn--soft">{access.reason}</Link> :
            manage ? <p>{access?.accepted ? "已同意当前版本" : "尚未同意当前版本"}</p> :
            <Button block onClick={() => void load("accept")}>单独同意上述数据出境并进入国际版</Button>}
          {!manage && <Link href="/me" replace className="lm-btn lm-btn--secondary">暂不同意，留在国内版</Link>}
        </>}
      {!leaving && !busy && access?.active && <Button variant="danger" onClick={async () => {
        if (await confirmAction("撤回国际社区授权", "将结束全部国际社区会话。国内账号、展柜和投稿仍可使用。"))
          await load("revoke");
      }}>撤回国际社区授权</Button>}
    </section>
  </>;
}
