"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useAuth } from "@/features/auth/useAuth";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { accountAction, checkOwner, communityCall, openCommunity, SessionEnded,
  type Access, type CommunitySession } from "@/lib/api/international";
import CommunityBoard from "./CommunityBoard";

export default function CommunityGate({ manage }: { manage: boolean }) {
  const { user, ready, isLoggedIn } = useAuth();
  return <>
    <TopBar title={manage ? "国际社区数据授权" : "乐模国际版"} showBack backHref="/me" />
    <div className="lm-page">
      <div className="lm-board lm-col lm-col--loose">
        {!ready ? <p role="status">正在确认账号…</p> : !user || !isLoggedIn ?
          <LoginPrompt title="使用现有乐模账号登录" /> :
          <AccountCommunity key={user.id} owner={user.id} manage={manage} />}
      </div>
    </div>
  </>;
}

function AccountCommunity({ owner, manage }: { owner: string; manage: boolean }) {
  const [access, setAccess] = useState<Access>();
  const [session, setSession] = useState<CommunitySession>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);

  const invalidate = useCallback((message: string) => {
    generation.current++;
    setSession(undefined);
    setAccess(undefined);
    setError(message);
    setBusy(false);
  }, []);

  const load = useCallback(async (action: "enter" | "accept" | "revoke") => {
    const n = ++generation.current;
    setBusy(true);
    setError("");
    try {
      if (action === "revoke") {
        await accountAction(owner, "revoke");
        if (n === generation.current) {
          setRevoked(true);
          setSession(undefined);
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
      const next = await openCommunity(owner, state, action === "accept", () => n === generation.current);
      if (n === generation.current) setSession(next);
    } catch {
      if (n === generation.current) setError("操作未完成，请检查网络后重试");
    } finally {
      if (n === generation.current) setBusy(false);
    }
  }, [owner, manage, access]);

  useEffect(() => {
    // 只在实际打开入口时换票。切换账号时由父组件按账号重新挂载。
    void load("enter");
    const check = () => {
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

  const request = useCallback(async <T,>(path: string, body?: unknown) => {
    if (!session) throw new SessionEnded("请重新进入");
    try { return await communityCall<T>(owner, path, body, session.token); }
    catch (e) {
      if (e instanceof SessionEnded) invalidate(e.message);
      throw e;
    }
  }, [owner, session, invalidate]);

  const notice = access?.notice;
  return <>
    <div className="lm-row--between">
      <Link className="lm-btn lm-btn--secondary" href="/me" replace>切回国内版</Link>
      {session && <Link className="lm-btn lm-btn--soft" prefetch={false} href="/community?manage=1">管理授权</Link>}
    </div>
    {session ? <CommunityBoard session={session} request={request} /> :
      <section className="lm-card lm-card--pad lm-col lm-col--loose">
        {busy ? <p role="status">正在确认国际社区权限…</p> : revoked ?
          <p role="status">授权已撤回。原展柜和国内账号不受影响。已有社区资料可从帮助中心申请处理。</p> :
          error ? <><p role="alert">{error}</p><Button onClick={() => void load("enter")}>重试</Button></> :
          !notice ? <p>国际社区暂未开放。</p> : <>
            <h2>使用同一个账号，加入国际社区</h2>
            <p>你可以在这里发帖、评论和收发私信。展柜、私人备注、手机号和密码继续保存在国内。</p>
            <p>为识别你的社区身份、展示讨论和管理安全，{notice.recipient} 将在{notice.region}接收、存储并处理社区专用编号、必要权限、访问 IP 和日志，以及你在社区提交的帖子、评论、私信和举报。公开发帖和评论通过审核后对社区成员可见。</p>
            <p className="lm-meta">接收方联系方式为 {notice.contact}。查阅、更正、删除等权利可通过以下方式申请。{notice.rights}</p>
            <p className="lm-meta">服务地址为 {notice.origin}，说明版本为 {notice.version}。可在设置中撤回授权，拒绝或撤回不影响国内版使用。</p>
            {access?.reason ? <Link href="/me/privacy" className="lm-btn lm-btn--soft">{access.reason}</Link> :
              manage ? <p>{access?.accepted ? "已同意当前版本" : "尚未同意当前版本"}</p> :
              <Button block onClick={() => void load("accept")}>单独同意上述数据出境并进入国际版</Button>}
            {!manage && <Link href="/me" replace className="lm-btn lm-btn--secondary">暂不同意，留在国内版</Link>}
          </>}
        {!busy && access?.active && <Button variant="danger" onClick={async () => {
          if (await confirmAction("撤回国际社区授权", "将结束全部国际社区会话。国内账号、展柜和投稿仍可使用。"))
            await load("revoke");
        }}>撤回国际社区授权</Button>}
      </section>}
  </>;
}
