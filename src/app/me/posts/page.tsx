"use client";

/**
 * 我的帖子（路由 /me/posts）
 * 当前登录身份发布的笔记列表 —— 远程按 authorId 查询（服务端真实数据，
 * 含照片派生回填）；mock 离线模式回落演示用户本地帖。
 * 渲染与「我的喜欢/收藏」（SavedPostList）同款瀑布流；卡片进详情页后，
 * 本人远程帖可走 PostManage 编辑/删除（既有门控，不在此页重复）。
 */
import { useEffect, useState } from "react";
import TopBar from "@/components/ui/TopBar";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { IconFileText } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getPostsByAuthor } from "@/lib/api";
import type { Post } from "@/lib/types";

export default function MyPostsPage() {
  const { user, loggedOut, ready } = useAuth();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const authorId = user?.id ?? null;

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
          <WaterfallFeed>
            {posts.map((post) => (
              <NoteCard key={post.id} post={post} />
            ))}
          </WaterfallFeed>
        )}
      </div>
    </>
  );
}
