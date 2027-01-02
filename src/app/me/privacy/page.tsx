"use client";

import { capabilities } from "@/lib/edition/capabilities";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useContext, useEffect, useRef, useState } from "react";
import { AgeContext } from "@/components/ui/MainShell";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { SmsVerification } from "@/features/auth/SmsVerification";
import Policies from "@/components/ui/Policies";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { hideProfileDetails } from "@/lib/api/account";
import { isDemoSession } from "@/lib/pocketbase";
import { clearSearches, savesSearches, setSearchSaving } from "@/lib/searchPrivacy";
import { featureFlags } from "@/lib/config";
import { IconChevronRight } from "@/components/ui/Icons";

const AgeSheet = dynamic(() => import("@/features/youth/Youth").then(m => m.AgeSheet));

function AgeSettings({ initiallyOpen }: { initiallyOpen: boolean }) {
  const props = useContext(AgeContext);
  const [open, show] = useState(initiallyOpen);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!props) return null;
  return (
    <>
      <button type="button" className="lm-list-item" aria-haspopup="dialog"
        ref={trigger} onClick={() => show(true)}>
        <span className="lm-list-item__main">年龄声明</span>
        <span className="lm-meta" role="status">{props.view.band === "adult" ? "已满 18 周岁" : "待确认"}</span>
        <IconChevronRight size={16} />
      </button>
      {open && <AgeSheet key={props.id} {...props} close={() => show(false)}
        restore={() => trigger.current?.focus({ preventScroll: true })} />}
    </>
  );
}

function Row({ href, label }: { href: string; label: string }) {
  return <Link className="lm-list-item" href={href}>
    <span className="lm-list-item__main">{label}</span><IconChevronRight size={16} />
  </Link>;
}

export default function PrivacyPage() {
  const { user, ready, isLoggedIn, refresh } = useAuth();
  const toast = useToast();
  const ageLink = usePathname() === "/me/privacy/youth";
  const [saving, setSaving] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const account = isLoggedIn && user && !isDemoSession() ? user : null;
  useEffect(() => {
    const sync = () => setSaving(savesSearches());
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  async function changeHistory(action: "clear" | "pause" | "resume") {
    if (action !== "resume" && !await confirmAction(action === "clear" ? "清空搜索与浏览偏好" : "关闭并清空记录",
      "将清除本机所有账号的搜索历史和用于推荐的浏览偏好。草稿和藏品不受影响。")) return;
    try {
      if (action === "clear") clearSearches();
      else setSearchSaving(action === "resume");
      toast.show(action === "resume" ? "已开启记录" : "已清空本机记录", "success");
    } catch {
      toast.show("无法修改本机存储，请检查浏览器设置", "error");
    }
    setSaving(savesSearches());
  }

  async function hideDetails() {
    if (!account || !await confirmAction("清除公开资料", "将删除地区并把性别设为保密。你可以随时在编辑资料中重新填写。")) return;
    setBusy(true);
    try {
      await hideProfileDetails(account.id);
      await refresh();
      toast.show("地区已清除，性别已设为保密", "success");
    } catch {
      toast.show("未能确认保存结果，请检查网络与登录状态", "error");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <TopBar title="隐私与账号" showBack backHref="/me" />
    <div className="lm-page lm-settings">
      <section>
        <h2>本机记录</h2>
        <div className="lm-panel">
          <button className="lm-list-item" role="switch" aria-checked={!!saving} disabled={saving === undefined}
            onClick={() => void changeHistory(saving ? "pause" : "resume")}>
            <span className="lm-list-item__main">保存搜索与浏览偏好</span>
            <span className="lm-switch" aria-hidden />
          </button>
          <button className="lm-list-item" onClick={() => void changeHistory("clear")}>清空搜索与浏览偏好</button>
        </div>
        <p className="lm-meta">含全站和改件搜索。最近浏览的模型和帖子仅在本机用于推荐，最多保留 100 条。</p>
      </section>
      {account && <section>
        <h2>公开资料与互动</h2>
        <p className="lm-meta">普通收藏仅自己可见，点赞可能公开。新增藏品与收藏集默认仅自己可见，原公开内容保持展示，可在展柜逐件编辑。申请公开的图文可能送阿里云 AI 审核，可通过帮助中心申请人工复核。</p>
        <div className="lm-panel">
          <div className="lm-settings__detail">
            <b>{account.name}</b>
            <p className="lm-meta">地区 · {account.region || "未填写"}　性别 · {account.gender || "保密"}</p>
            {(account.region || (account.gender && account.gender !== "保密")) &&
              <Button variant="soft" loading={busy} onClick={hideDetails}>清除地区并隐藏性别</Button>}
          </div>
          <Row href={"/u/" + encodeURIComponent(account.handle)} label="查看我的公开主页" />
          <Row href="/me/edit" label="编辑资料" />
          {featureFlags.userBlocks && <Row href="/me/blocks" label="黑名单" />}
        </div>
      </section>}
      <section>
        <h2>账号与服务</h2>
        {account && <SmsVerification key={account.id} account={account.isAdmin ? undefined : account} />}
        <div className="lm-panel">
          {account && <AgeSettings key={account.id} initiallyOpen={ageLink} />}
          {!account && ready && ageLink && <Row href="/login?returnTo=/me/privacy/youth" label="登录后确认年龄" />}
          {account && capabilities.managePairing && <Link prefetch={false} href="/community?manage=1" className="lm-list-item">
            <span className="lm-list-item__main">跨站数据授权</span><IconChevronRight size={16} />
          </Link>}
          {account && <Row href="/me/privacy/rights" label="个人信息查阅、导出与申请" />}
          <Policies />
          {account ? <Row href="/me/privacy/close" label="注销账号" /> :
            ready && <Row href="/login?returnTo=/me/privacy" label="登录本人账号管理资料与注销" />}
        </div>
      </section>
    </div>
  </>;
}
