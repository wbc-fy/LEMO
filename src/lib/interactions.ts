"use client";

/**
 * ============================================================
 * 互动状态中心 —— 喜欢（点赞）/ 收藏 统一读写与跨组件同步
 * ============================================================
 * 背景：喜欢与收藏记录存于 localStorage（首版无后端），
 * 但同一帖子会同时出现在「首页瀑布流 / 详情页 / 我的喜欢 / 我的收藏」，
 * 任意一处切换后其他挂载中的组件需要即时联动。
 *
 * 方案：所有读写经过本模块 —— 写入后广播自定义事件 lemo:interactions，
 * useInteractions() 订阅该事件（含跨标签页 storage 事件）刷新本地状态。
 * 后端接入后只需把 toggle 实现换成接口调用 + 广播，组件层零改动。
 */
import { useCallback, useEffect, useState } from "react";
import {
  getFavoritedPostIds,
  getLikeCount,
  getLikedPostIds,
  toggleFavoritePost,
  toggleLikePost,
} from "@/lib/api";
import { applyPostLikeCountChange, POST_LIKE_COUNT_CHANGE } from "@/lib/api/interactions";
import { INTERACTION_EVENT } from "@/lib/config";

export interface InteractionState {
  /** 已喜欢（点赞）的帖子 ID */
  liked: string[];
  /** 已收藏的帖子 ID */
  favorited: string[];
}

/** 读取全量互动状态（SSR 安全：服务端返回空状态） */
export function readInteractions(): InteractionState {
  return {
    liked: getLikedPostIds(),
    favorited: getFavoritedPostIds(),
  };
}

/**
 * 互动状态 Hook：
 * - 首帧固定空状态（保证 SSR/CSR 水合一致），挂载后读取本地记录；
 * - 订阅同页广播与跨标签页 storage 事件，任何一处切换全站联动；
 * - toggleLike / toggleFavorite 返回切换后的最新状态，便于就地更新计数。
 */
export function useInteractions() {
  const [state, setState] = useState<InteractionState>({ liked: [], favorited: [] });

  useEffect(() => {
    const refresh = () => setState(readInteractions());
    refresh();
    window.addEventListener(INTERACTION_EVENT, refresh);
    const onStorage = (event: StorageEvent) => {
      if (event.key === POST_LIKE_COUNT_CHANGE) applyPostLikeCountChange(event.newValue);
      refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(INTERACTION_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggleLike = useCallback((postId: string): boolean => {
    const nowLiked = toggleLikePost(postId);
    window.dispatchEvent(new Event(INTERACTION_EVENT));
    return nowLiked;
  }, []);

  const toggleFavorite = useCallback((postId: string): boolean => {
    const nowFav = toggleFavoritePost(postId);
    window.dispatchEvent(new Event(INTERACTION_EVENT));
    return nowFav;
  }, []);

  return {
    liked: state.liked,
    favorited: state.favorited,
    isLiked: (id: string) => state.liked.includes(id),
    isFavorited: (id: string) => state.favorited.includes(id),
    /** 点赞展示数：权威基线 + 未确认乐观增量（写穿回拉后经广播触发重渲染取新值） */
    likeCountOf: (id: string, fallback: number) => getLikeCount(id, fallback),
    toggleLike,
    toggleFavorite,
  };
}
