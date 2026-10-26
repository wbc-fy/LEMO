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
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import {
  IconArchive,
  IconCabinet,
  IconChevronRight,
  IconComment,
  IconStar,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import {
  clearPostDraft,
  deletePost,
  getMyPostsByStatus,
  postDraftOwnerId,
  readPostDraft,
  republishDraft,
} from "@/lib/api";
import { postStatusMeta, storageKeys } from "@/lib/config";
import type { Post } from "@/lib/types";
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
        href: "/cabinet",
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
  // 初始化函数只在客户端挂载时执行一次（本页 "use client"，localStorage 可用）
  const [drafts, setDrafts] = useState<DraftEntry[]>(collectDrafts);
  const toast = useToast();

  /* ---- ① 我的稿件（服务端权威）：draft = 被退回，pending = 重新发布后待审 ---- */
  const [returned, setReturned] = useState<Post[]>([]);
  const [waiting, setWaiting] = useState<Post[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [busyId, setBusyId] = useState("");

  const loadPosts = useCallback(async () => {
    // ⚠️ 不要在这里用 sessionUserId() 做门控：它读的是 pocketbase.ts 的模块级 client，
    // 本页首次挂载时 pb() 还没被任何代码调用过 → client 为 null → 恒返回 null，
    // 会把**已登录**用户也判成游客、整个「我的稿件」段永远空（本地 UI 冒烟实测踩中）。
    // 登录态由 getMyPostsByStatus 内部的 remoteBoot() 负责（它初始化 client 并恢复会话）；
    // 游客查询返回 200-空（listRule 只放行本人），天然就是"没有稿件"，无需额外门控。
    setLoadingPosts(true);
    const [d, p] = await Promise.all([
      getMyPostsByStatus("draft"),
      getMyPostsByStatus("pending"),
    ]);
    setReturned(d);
    setWaiting(p);
    setLoadingPosts(false);
  }, []);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const msg = (err: unknown) =>
    err instanceof Error && err.message ? err.message : String(err ?? "未知错误");

  /** 重新发布：draft → pending（**进待审队列，不是直接公开**——文案必须说清，
   *  否则作者以为发了、别人却看不到，就是下一次"帖子消失了"的客诉） */
  const onRepublish = async (post: Post) => {
    setBusyId(post.id);
    try {
      const res = await republishDraft(post.id);
      toast.show(
        res.ok ? "已提交，待管理员审核后重新发布" : (res.error ?? "提交失败"),
        res.ok ? "success" : "error"
      );
    } catch (err) {
      toast.show(`提交失败：${msg(err)}`, "error");
    } finally {
      setBusyId("");
      // 无论成败都重拉：失败也可能是状态已被别处改掉（并发处置），列表要对齐服务器
      await loadPosts();
    }
  };

  /** 删除稿件：作者自删保持**硬删**、不进回收站（用户定调，与管理员处置分开语义） */
  const onDeletePost = async (post: Post) => {
    if (!window.confirm(`确定删除稿件「${post.title}」吗？删除后不可恢复。`)) return;
    setBusyId(post.id);
    try {
      await deletePost(post.id);
      toast.show("稿件已删除", "success");
    } catch (err) {
      toast.show(`删除失败：${msg(err)}`, "error");
    } finally {
      setBusyId("");
      await loadPosts();
    }
  };

  /** 删除表单草稿 = 破坏性操作，需确认（规范 §04.2 全局交互约束） */
  const onDelete = (entry: DraftEntry) => {
    if (!window.confirm(`确定删除「${entry.label}」吗？删除后不可恢复。`)) return;
    // 发帖快照按 uid 分键，走 clearPostDraft（与发布页同一把钥匙，别在这儿拼字符串）
    if (entry.key.startsWith(storageKeys.postDraftPrefix)) clearPostDraft(postDraftOwnerId());
    else storageRemove(entry.key);
    setDrafts(collectDrafts());
    toast.show("草稿已删除", "success");
  };

  const postRows = [...returned, ...waiting];

  return (
    <>
      <TopBar title="草稿箱" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
        {/* ① 我的稿件（服务端权威：被退回 / 待审） */}
        <section className="lm-col" style={{ gap: 8 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>我的稿件</h2>
          <p className="lm-meta" style={{ margin: 0 }}>
            发帖写到一半自动存在这里（只有你看得见），以及被管理员退回的帖子。
            自动草稿点「编辑」补齐后发布；被退回的改完点「重新发布」进入待审队列，审核通过才重新公开。
          </p>
          {loadingPosts ? (
            <SkeletonRows count={2} />
          ) : postRows.length === 0 ? (
            <EmptyState
              icon={<IconComment size={40} strokeWidth={1.5} />}
              text="没有未提交、被退回或待审的稿件"
            />
          ) : (
            <div className="lm-panel">
              {postRows.map((p, i) => {
                const isPending = p.status === "pending";
                /* 自动草稿判据：draft 且**没有** modNote——管理员退回时原因是必填项
                   （admin.dispositionPost 的 return 分支），所以无原因只可能是
                   批次14 打字时自动存下的那条 */
                const isAutoDraft = p.status === "draft" && !p.modNote;
                const meta = postStatusMeta[isPending ? "pending" : "draft"];
                return (
                  <div key={p.id}>
                    {i > 0 ? <div className="lm-panel__divider" /> : null}
                    <div className="lm-col" style={{ gap: 8, padding: "12px 16px" }}>
                      <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                        <span className="lm-row" style={{ gap: 6, minWidth: 0, alignItems: "center" }}>
                          {/* 状态不只靠颜色：徽章一律带文字（postStatusMeta.label） */}
                          <span
                            className={
                              isPending
                                ? "lm-badge lm-badge--info"
                                : isAutoDraft
                                  ? "lm-badge lm-badge--neutral"
                                  : "lm-badge lm-badge--warning"
                            }
                            style={{ flex: "none" }}
                          >
                            {isAutoDraft ? "未提交" : meta.label}
                          </span>
                          <b className="lm-ellipsis-1" style={{ fontSize: 14, minWidth: 0 }}>{p.title}</b>
                        </span>
                        <span className="lm-meta" style={{ flex: "none" }}>{timeAgo(p.time)}</span>
                      </div>
                      {p.modNote ? (
                        <p className="lm-meta" style={{ margin: 0 }}>处置原因：{p.modNote}</p>
                      ) : null}
                      <p className="lm-meta" style={{ margin: 0 }}>
                        {isAutoDraft
                          ? "打字时自动存下的草稿，只有你看得见。图片不在草稿里——先「编辑」补齐再发布。"
                          : meta.hint}
                      </p>
                      <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <Link href={`/publish?edit=${p.id}`} className="lm-btn lm-btn--soft lm-btn--sm">
                          编辑
                        </Link>
                        {isPending || isAutoDraft ? null : (
                          <Button
                            size="sm"
                            loading={busyId === p.id}
                            onClick={() => void onRepublish(p)}
                          >
                            重新发布
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="soft"
                          disabled={busyId === p.id}
                          onClick={() => void onDeletePost(p)}
                        >
                          删除
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ② 表单草稿（本机 blob，与①不同源：只在这台设备上） */}
        <section className="lm-col" style={{ gap: 8 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>表单草稿（本机）</h2>
          <p className="lm-meta" style={{ margin: 0 }}>
            发帖、展柜录入藏品、编辑收藏集时，未提交内容会自动保存在本机浏览器（崩溃/断网不丢失）；
            重新打开对应表单即自动恢复。<b>只存在于这台设备</b>，不在服务器上——
            发帖那份一旦成功写上服务器就会挪到上面的「我的稿件」里。
          </p>
          {drafts.length === 0 ? (
            <EmptyState
              icon={<IconArchive size={40} strokeWidth={1.5} />}
              text="没有待恢复的表单草稿"
            />
          ) : (
            <div className="lm-panel">
              {drafts.map((entry, i) => (
                <div key={entry.key}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden>
                      <entry.icon size={19} strokeWidth={1.7} />
                    </span>
                    <span className="lm-list-item__main">
                      {entry.label}
                      <span className="lm-meta lm-ellipsis-1" style={{ display: "block", fontSize: 12 }}>
                        {entry.preview}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onDelete(entry)}
                      style={{
                        flex: "none", border: "none", background: "none", cursor: "pointer",
                        color: "var(--lemo-danger)", fontSize: 13, padding: "8px 4px",
                      }}
                      aria-label={`删除${entry.label}`}
                    >
                      删除
                    </button>
                    <Link
                      href={entry.href}
                      className="lm-list-item__arrow"
                      aria-label={`${entry.hrefLabel}继续编辑`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 2, color: "var(--lemo-text-muted)", fontSize: 12, textDecoration: "none" }}
                    >
                      {entry.hrefLabel}
                      <IconChevronRight size={15} strokeWidth={2} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
