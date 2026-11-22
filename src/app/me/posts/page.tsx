"use client";

/**
 * 我的帖子（路由 /me/posts）
 * 当前登录身份发布的笔记列表 —— 远程按 authorId 查询（服务端真实数据，
 * 含照片派生回填）；mock 离线模式回落演示用户本地帖。
 * 渲染与「我的喜欢/收藏」（SavedPostList）同款瀑布流；卡片进详情页后，
 * 本人远程帖可走 PostManage 编辑/删除（既有门控，不在此页重复）。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconFileText } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { useToast } from "@/components/ui/Toast";
import { deletePost, getPostsByAuthor, republishDraft } from "@/lib/api";
import type { Post } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

/** B3 收口：管理视图每行状态+更新时间+主操作；撤回/删除收进菜单；
 *  动作失败保留原显示（state 不动）+ toast，不静默改列表。 */
const STATUS_META: Record<string, { label: string; tone: string }> = {
  published: { label: "已发布", tone: "success" },
  pending: { label: "待审核", tone: "warning" },
  draft: { label: "草稿", tone: "neutral" },
  removed: { label: "回收站", tone: "neutral" },
};

export default function MyPostsPage() {
  const { user, loggedOut, ready } = useAuth();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const authorId = user?.id ?? null;
  const toast = useToast();

  /* 动作失败保留原显示：state 不动 + toast（B3 判据「状态更新失败恢复原显示」） */
  const remove = async (post: Post) => {
    if (!window.confirm(`删除「${post.title || "无标题"}」？作者删除不可恢复（运营处置才进回收站）。`)) return;
    try {
      await deletePost(post.id);
      setPosts((list) => list?.filter((x) => x.id !== post.id) ?? null);
      toast.show("已删除", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "删除失败，请稍后重试", "error");
    }
  };
  const resubmit = async (post: Post) => {
    try {
      const r = await republishDraft(post.id);
      if (!r.ok) throw new Error(r.error || "重新提交失败");
      setPosts((list) => list?.map((x) => (x.id === post.id ? { ...x, status: "pending" as const } : x)) ?? null);
      toast.show("已重新提交，等待审核", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "重新提交失败，请稍后重试", "error");
    }
  };

  /* 身份就绪后按 authorId 拉取；authStore 变化（登录/登出）触发 useAuth
   * 重渲染 → authorId 变化 → 自动重取（与 SavedPostList 的 idsKey 同款约定） */
  useEffect(() => {
    if (!authorId) {
      setPosts(null);
      return;
    }
    let alive = true;
    getPostsByAuthor(authorId)
      .then((list) => {
        if (alive) setPosts(list);
      })
      .catch(() => {
        if (alive) setPosts([]); // 拉取失败按空列表展示（EmptyState），不炸页面
      });
    return () => {
      alive = false;
    };
  }, [authorId]);

  return (
    <>
      <TopBar title="我的帖子" showBack backHref="/me" />
      <div className="lm-page" style={{ maxWidth: 960 }}>
        {loggedOut ? (
          <LoginPrompt title="登录后查看「我的帖子」" />
        ) : !ready || !posts ? (
          <SkeletonRows count={3} />
        ) : posts.length === 0 ? (
          <EmptyState
            icon={<IconFileText size={40} strokeWidth={1.5} />}
            text="还没有发布过笔记，点底部「发布」分享你的第一件作品吧"
          />
        ) : (
          <div className="lm-panel">
            {posts.map((post, i) => {
              const st = post.status ?? "published";
              const meta = STATUS_META[st] ?? STATUS_META.published;
              const returned = st === "draft" && Boolean(post.modNote);
              return (
                <div key={post.id}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-list-item lm-col" style={{ gap: 6 }}>
                    <span className="lm-row lm-row--between" style={{ gap: 8 }}>
                      <Link href={`/posts/${post.id}`} className="lm-ellipsis-1" style={{ fontSize: 14, fontWeight: 600 }}>
                        {post.title || "（无标题）"}
                      </Link>
                      <span className={`lm-badge lm-badge--${meta.tone}`}>{returned ? "被退回" : meta.label}</span>
                    </span>
                    <span className="lm-meta">
                      更新 {timeAgo(post.lastReplyTime || post.time)}
                      {returned ? ` · 退回原因：${post.modNote}` : ""}
                    </span>
                    <span className="lm-row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      {st === "draft" ? (
                        <Link href={`/publish?edit=${post.id}`} className="lm-btn lm-btn--sm lm-btn--primary">继续编辑</Link>
                      ) : st === "removed" ? (
                        <span className="lm-meta">30 天内可在运营回收站恢复</span>
                      ) : (
                        <Link href={`/posts/${post.id}`} className="lm-btn lm-btn--sm lm-btn--soft">查看</Link>
                      )}
                      {returned ? (
                        <Button size="sm" variant="secondary" onClick={() => void resubmit(post)}>重新提交审核</Button>
                      ) : null}
                      <details style={{ marginLeft: "auto" }}>
                        <summary className="lm-btn lm-btn--sm lm-btn--soft" style={{ cursor: "pointer", listStyle: "none" }}>更多</summary>
                        <span className="lm-col" style={{ gap: 6, padding: 8 }}>
                          {st !== "removed" ? (
                            <Link href={`/publish?edit=${post.id}`} className="lm-btn lm-btn--sm lm-btn--soft">编辑</Link>
                          ) : null}
                          <Button size="sm" variant="danger" onClick={() => void remove(post)}>删除</Button>
                        </span>
                      </details>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
