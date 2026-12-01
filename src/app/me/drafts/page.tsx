"use client";

/**
 * 草稿箱（路由 /me/drafts）—— 同页两类草稿，来源与权威性完全不同：
 *
 * ① **我的稿件**（服务端权威，迁移 1793132800）：被管理员退回的帖子（status=draft）
 *    与已重新发布、正在待审的帖子（status=pending）。可编辑 / 重新发布 / 删除。
 *    重新发布进的是**待审队列**不是直接公开（用户定调），故按钮文案与 toast 都要
 *    把"待管理员审核"说清楚，否则作者会以为发了却没人看得见。
 *    退回原因（modNote）随行展示——不告诉作者哪儿违规，退回就只是"帖子消失了"。
 *    批次14 起同一列表里还有一类：发帖打字时**自动存下的草稿**（status=draft 且无
 *    modNote——管理员退回必填原因，所以「无 modNote」就是自动草稿的判据）。它标
 *    「未提交」，且刻意**不给「重新发布」按钮**：图片没进草稿，直接提交会发出一条
 *    缺图的帖；必须先「编辑」补齐再发布。
 * ② **表单草稿**（本机 blob，原有）：展柜两个表单 + 发帖未上传的快照（批次14），
 *    断网/中断保留未提交内容，重开对应表单即自动恢复。
 *
 * 刻意不合并成一个列表：①在服务器上、跨设备可见、有状态机；②只在本机、无状态。
 * 混排会让人误以为表单草稿也躺在服务器上（换台设备就找不到 = 又一次"内容丢了"）。
 * 表单草稿是无类型本地存储 blob：字段一律防御性读取（typeof 收窄），坏数据按无草稿处理。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import {
  IconArchive,
  IconCabinet,
  IconMore,
  IconChevronRight,
  IconComment,
  IconStar,
  type IconProps,
} from "@/components/ui/Icons";
import Cover from "@/components/ui/Cover";
import Tabs from "@/components/ui/Tabs";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { listMyModPartsResult } from "@/lib/api/modparts";
import { useToast } from "@/components/ui/Toast";
import {
  clearPostDraft,
  deletePost,
  getMyPostsByStatus,
  postDraftOwnerId,
  readPostDraft,
  republishDraft,
} from "@/lib/api";
import { featureFlags, storageKeys } from "@/lib/config";
import type { ModPart, Post } from "@/lib/types";
import { storageGet, storageRemove, timeAgo } from "@/lib/utils";

interface DraftEntry {
  key: string;
  label: string;
  preview: string;
  icon: (p: IconProps) => React.ReactElement;
  /** 继续编辑的去处（展柜两个表单 vs 发布页） */
  href: string;
  hrefLabel: string;
}

/** 防御性取字符串字段（trim 后空串视为未填） */
function str(obj: Record<string, unknown>, field: string): string {
  const v = obj[field];
  return typeof v === "string" ? v.trim() : "";
}

/** 扫描本机草稿（与两个表单的 readDraft 校验语义对齐：
 *  藏品草稿有实际填写内容才算；收藏集草稿须 blocks 为数组——CollectionEditor 同款校验） */
function collectDrafts(): DraftEntry[] {
  const out: DraftEntry[] = [];
  const item = storageGet<Record<string, unknown> | null>(storageKeys.addItemDraft, null);
  if (item && typeof item === "object") {
    const name = str(item, "name");
    const note = str(item, "note");
    if (name || note) {
      out.push({
        key: storageKeys.addItemDraft,
        label: "藏品录入草稿",
        preview: name || note,
        icon: IconCabinet,
        href: "/cabinet#add",
        hrefLabel: "去展柜",
      });
    }
  }
  const set = storageGet<Record<string, unknown> | null>(storageKeys.setEditorDraft, null);
  if (set && typeof set === "object" && Array.isArray(set.blocks)) {
    const title = str(set, "title");
    if (title || set.blocks.length > 0) {
      out.push({
        key: storageKeys.setEditorDraft,
        label: "收藏集编辑草稿",
        preview: title || `${set.blocks.length} 个内容块`,
        icon: IconStar,
        href: "/cabinet",
        hrefLabel: "去展柜",
      });
    }
  }
  /* 发帖的本机快照：只列**还没能上服务器**的那些——已经落成草稿行的会出现在上面
     ①「我的稿件」里，两处同列等于让同一条草稿看起来像两条。
     身份用 postDraftOwnerId()（与发布页写快照同一个算法），否则发布页存 A 键、
     这里读 B 键，草稿会"凭空消失"。 */
  const postOwner = postDraftOwnerId();
  const post = readPostDraft(postOwner);
  if (post && !post.serverDraft) {
    out.push({
      key: `${storageKeys.postDraftPrefix}${postOwner}`,
      label: "发帖草稿（未上传）",
      preview: post.title || post.content,
      icon: IconComment,
      href: "/publish",
      hrefLabel: "去发布",
    });
  }
  return out;
}

export default function DraftsPage() {
  const { user, loggedOut, ready, isRemote } = useAuth();
  const uid = user?.id;
  const [local, setLocal] = useState<DraftEntry[]>([]);
  const [tab, setTab] = useState("notes");
  const [accountPosts, setAccountPosts] = useState<{ uid: string; items: Post[] } | null>(null);
  const [parts, setParts] = useState<{ uid: string; items: ModPart[] } | null>(null);
  const [error, setError] = useState(false);
  const [partError, setPartError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState("");
  const acting = useRef(false);
  const toast = useToast();
  const canManageParts = featureFlags.modPartsIndex;
  const canEditParts = canManageParts && featureFlags.modPartsUpload;

  const reread = useCallback(() => setLocal(collectDrafts()), []);
  useEffect(() => { if (ready) reread(); }, [ready, reread, uid]);

  useEffect(() => {
    if (!ready || !isRemote || loggedOut || !uid) return;
    let active = true;
    setError(false);
    void Promise.all([
      getMyPostsByStatus("draft", { strict: true }),
      getMyPostsByStatus("pending", { strict: true }),
    ]).then(([draft, pending]) => {
      if (active) setAccountPosts({ uid, items: [...draft, ...pending].sort((a, b) => b.time.localeCompare(a.time)) });
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [ready, isRemote, loggedOut, uid, reload]);

  useEffect(() => {
    if (tab !== "parts" || !ready || !isRemote || loggedOut || !uid) return;
    let active = true;
    setPartError(false);
    void listMyModPartsResult().then((result) => {
      if (!active) return;
      if (result.data) setParts({ uid, items: result.data.filter((part) => (part.status ?? "draft") === "draft") });
      else setPartError(true);
    }).catch(() => {
      if (active) setPartError(true);
    });
    return () => { active = false; };
  }, [ready, isRemote, loggedOut, uid, tab, reload]);

  const act = async (post: Post, action: "resubmit" | "delete") => {
    if (acting.current) return;
    if (action === "delete" && !window.confirm(`删除「${post.title || "无标题"}」？删除后不可恢复。`)) return;
    acting.current = true;
    setBusy(post.id);
    try {
      if (action === "delete") await deletePost(post.id);
      else {
        const result = await republishDraft(post.id);
        if (!result.ok) throw new Error(result.error || "重新提交失败");
      }
      setAccountPosts((current) => !current || current.uid !== uid ? current : {
        ...current,
        items: action === "delete" ? current.items.filter((item) => item.id !== post.id)
          : current.items.map((item) => item.id === post.id ? { ...item, status: "pending" } : item),
      });
      toast.show(action === "delete" ? "稿件已删除" : "已提交，等待管理员审核", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "稿件操作失败，请重试", "error");
    } finally {
      acting.current = false;
      setBusy("");
    }
  };

  const removeLocal = (entry: DraftEntry) => {
    if (!window.confirm(`删除「${entry.label}」？删除后不可恢复。`)) return;
    if (entry.key.startsWith(storageKeys.postDraftPrefix)) clearPostDraft(postDraftOwnerId());
    else storageRemove(entry.key);
    reread();
    toast.show("本机草稿已删除", "success");
  };

  const posts = ready && isRemote && !loggedOut && accountPosts?.uid === uid ? accountPosts?.items : undefined;
  const partItems = ready && isRemote && !loggedOut && parts?.uid === uid ? parts?.items : undefined;
  const loadingAccount = !ready || (isRemote && !loggedOut && !posts && !error);
  const tabItems = [
    { key: "notes", label: "笔记草稿" },
    ...(canManageParts ? [{ key: "parts", label: "改件草稿" }] : []),
  ];

  const notesPanel = (
    <div className="lm-v31-account-list">
      {loadingAccount ? <SkeletonRows count={2} /> : null}
      {error ? <ErrorBox desc="账号草稿读取失败" onRetry={() => setReload((value) => value + 1)} /> : null}
      {ready && !isRemote ? <p className="lm-meta">当前无法连接账号草稿，本机草稿仍可继续编辑。</p> : null}
      {posts?.map((post) => {
        const waiting = post.status === "pending";
        const returned = !waiting && Boolean(post.modNote);
        return (
          <div className="lm-v31-row" key={post.id}>
            <Link className="lm-v31-row__lead" href={`/publish?edit=${encodeURIComponent(post.id)}`}>
              <span className="lm-v31-row-cover"><Cover cover={post.covers[0]} ratio="1-1" artSize={26} /></span>
              <span className="lm-v31-row-details">
                <b>{post.title || "无标题"}</b>
                <span className="lm-meta">{waiting ? "账号稿件 · 待审核" : returned ? "退回稿" : "账号草稿"} · {timeAgo(post.time)}</span>
                {returned ? <span className="lm-meta">{post.modNote}</span> : null}
              </span>
            </Link>
            <details className="lm-v31-menu">
              <summary className="lm-icon-btn" aria-label={`${post.title}的更多操作`}><IconMore size={21} /></summary>
              <div className="lm-v31-menu__panel">
                <Link className="lm-btn lm-btn--secondary" href={`/publish?edit=${encodeURIComponent(post.id)}`}>继续编辑</Link>
                {returned ? <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void act(post, "resubmit")}>重新提交</Button> : null}
                <Button variant="danger" disabled={Boolean(busy)} onClick={() => void act(post, "delete")}>删除</Button>
              </div>
            </details>
          </div>
        );
      })}
      {local.map((entry) => (
        <div className="lm-v31-row" key={entry.key}>
          <Link href={entry.href} className="lm-v31-row__lead">
            <span className="lm-v31-row-icon"><entry.icon size={22} aria-hidden /></span>
            <span className="lm-v31-row-details">
              <b>{entry.preview || entry.label}</b>
              <span className="lm-meta">本机草稿 · {entry.label}</span>
            </span>
          </Link>
          <details className="lm-v31-menu">
            <summary className="lm-icon-btn" aria-label={`${entry.label}的更多操作`}><IconMore size={21} /></summary>
            <div className="lm-v31-menu__panel">
              <Link className="lm-btn lm-btn--secondary" href={entry.href}>继续编辑</Link>
              <Button variant="danger" onClick={() => removeLocal(entry)}>删除</Button>
            </div>
          </details>
        </div>
      ))}
      {!loadingAccount && !error && !posts?.length && !local.length && (isRemote || loggedOut)
        ? <EmptyState icon={<IconArchive size={40} />} text="草稿箱暂时没有稿件" /> : null}
      <p className="lm-v31-notice">本机草稿可恢复文字，未上传的图片需重新选择。</p>
    </div>
  );

  const partsPanel = (
    <div className="lm-v31-account-list">
      {loggedOut ? <LoginPrompt title="登录后查看改件草稿" /> : !ready ? <SkeletonRows count={2} />
        : !isRemote ? <p className="lm-v31-notice">当前无法连接账号草稿。</p>
          : partError ? <ErrorBox desc="改件草稿读取失败" onRetry={() => setReload((value) => value + 1)} />
            : !partItems ? <SkeletonRows count={2} />
              : partItems.length ? partItems.map((part) => (
                <Link key={part.id} className="lm-v31-row lm-v31-row__lead" href={canEditParts ? `/publish/mod-part?draftId=${encodeURIComponent(part.id)}` : "/me/parts"}>
                  <span className="lm-v31-row-cover"><Cover cover={modPartCover(part)} ratio="1-1" artSize={26} /></span>
                  <span className="lm-v31-row-details">
                    <b>{part.title || "无标题"}</b>
                    <span className="lm-meta">账号草稿{part.created ? ` · ${timeAgo(part.created)}` : ""}</span>
                  </span>
                  <IconChevronRight size={16} aria-hidden />
                </Link>
              )) : <EmptyState icon={<IconArchive size={40} />} text="还没有改件草稿" />}
      <Link className="lm-btn lm-btn--secondary" href="/me/parts">前往投稿管理</Link>
    </div>
  );

  return (
    <>
      <TopBar title="草稿箱" showBack backHref="/me" />
      <main className="lm-page lm-task lm-v31-account-list">
        <Tabs className="lm-v3-profile-tabs" tabs={tabItems} activeKey={tab} onChange={setTab}
          panels={{ notes: notesPanel, parts: partsPanel }} />
      </main>
    </>
  );
}
