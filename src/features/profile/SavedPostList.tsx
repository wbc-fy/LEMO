"use client";

/**
 * 我的喜欢 / 我的收藏 —— 共用帖子列表
 * 数据流：interactions 本地记录（ids）→ getPostsByIds 取帖子 → 瀑布流展示。
 * ids 变化（详情页取消喜欢/收藏后返回）自动重新拉取，列表即时联动。
 */
import { useEffect, useMemo, useState } from "react";
import { IconHeart, IconStar } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import NoteCard from "@/components/post/NoteCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { getPostsByIds } from "@/lib/api";
import { useInteractions } from "@/lib/interactions";
import type { Post } from "@/lib/types";

interface SavedPostListProps {
  /** liked = 我的喜欢；favorited = 我的收藏 */
  kind: "liked" | "favorited";
}

export default function SavedPostList({ kind }: SavedPostListProps) {
  const { liked, favorited } = useInteractions();
  const ids = kind === "liked" ? liked : favorited;
  /* 以拼接 key 作为依赖：避免每次广播产生的新数组引用导致重复请求 */
  const idsKey = useMemo(() => ids.join(","), [ids]);

  const [posts, setPosts] = useState<Post[] | null>(null);

  useEffect(() => {
    if (!idsKey) {
      setPosts([]);
      return;
    }
    let alive = true;
    getPostsByIds(idsKey.split(","))
      .then((list) => {
        if (alive) setPosts(list);
      })
      .catch(() => {
        if (alive) setPosts([]);
      });
    return () => {
      alive = false;
    };
  }, [idsKey]);

  if (!posts) return null; // 首帧/加载中不渲染（数据极快，避免骨架屏闪烁）

  if (posts.length === 0) {
    return (
      <EmptyState
        icon={kind === "liked" ? <IconHeart size={40} strokeWidth={1.5} /> : <IconStar size={40} strokeWidth={1.5} />}
        text={
          kind === "liked"
            ? "还没有喜欢的笔记，去「发现」逛逛吧"
            : "还没有收藏的笔记，看到好内容记得点 ★ 收藏"
        }
      />
    );
  }

  return (
    <WaterfallFeed>
      {posts.map((post) => (
        // 喜欢列表心形常红（都是本机赞过的）；收藏列表按实际状态显示
        <NoteCard key={post.id} post={post} forceLiked={kind === "liked"} />
      ))}
    </WaterfallFeed>
  );
}
