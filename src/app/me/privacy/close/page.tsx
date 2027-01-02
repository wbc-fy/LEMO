"use client";

import { capabilities } from "@/lib/edition/capabilities";
import Link from "next/link";
import { useRef, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useAuth } from "@/features/auth/useAuth";
import { isDemoSession } from "@/lib/pocketbase";
import { SmsVerification } from "@/features/auth/SmsVerification";
import { closeAccount } from "@/lib/api/account";

function CloseForm({ id, handle }: { id: string; handle: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit() {
    if (lock.current || !input.current?.value) return;
    lock.current = true;
    setError("");
    try {
      if (!await confirmAction("永久注销", "确认注销 @" + handle + "？完成后无法撤销，也无法再用此账号登录。")) return;
      if (!input.current?.value) return;
      setBusy(true);
      const password = input.current.value;
      input.current.value = "";
      const message = await closeAccount(id, password);
      if (message) setError(message);
      else window.location.replace("/me/privacy/closed");
    } catch {
      setError("登录状态有变化，请重新登录后再操作");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <>
    <section className="lm-panel lm-settings__detail">
      <h2>注销 @{handle}</h2>
      <p>注销将永久删除账号及个人资料，所有设备上的登录凭证将失效。你将无法再管理该账号的内容。</p>
      <p>历史作品、笔记、评论、私信及审核记录可能保留。请先处理不希望保留的公开内容，备份重要文件和草稿。</p>
      <p>本机草稿、搜索记录和已下载的文件不会随账号自动清除。</p>
      {!capabilities.communityDrafts ? <>
        <p>核验密码后可查阅本人笔记和评论，或提交删除申请。请等申请办结后再注销。</p>
        <Link href="/me/privacy/rights">查阅历史内容与申请删除 ›</Link>
      </> : <Link href="/me/posts">管理我的笔记 ›</Link>}
      <Link href="/me/parts">管理我的改件 ›</Link>
      <Link href="/me/drafts">{!capabilities.communityDrafts ? "管理本机草稿" : "查看草稿箱"} ›</Link>
    </section>
    <SmsVerification account={{ id, handle }} resetOnly />
    <form className="lm-panel lm-settings__detail" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label htmlFor="close-password">当前密码</label>
      <input ref={input} id="close-password" type="password" autoComplete="current-password" className="lm-input" required disabled={busy} />
      <label className="lm-settings__agree"><input type="checkbox" required disabled={busy} />我已了解注销后果，并已处理需要保留或删除的内容</label>
      {error && <p role="alert" className="lm-field__error">{error}</p>}
      <Button variant="danger" type="submit" loading={busy}>{busy ? "正在注销，请勿离开" : "申请注销"}</Button>
    </form>
  </>;
}

export default function ClosePage() {
  const { user, ready, isLoggedIn } = useAuth();
  return <>
    <TopBar title="注销账号" showBack backHref="/me/privacy" />
    <div className="lm-page lm-settings">
      {!ready ? <p role="status">正在核对身份…</p> :
        !user || !isLoggedIn || isDemoSession() ? <Link href="/login?returnTo=/me/privacy">请登录本人账号后再操作</Link> :
        user.isAdmin || user.isBanned ? <p>管理员或封禁账号暂不支持自行注销。</p> :
        <CloseForm key={user.id} id={user.id} handle={user.handle} />}
    </div>
  </>;
}
