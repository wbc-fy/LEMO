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
 *
 * 2026-12-07 首屏性能批：从「每个消费组件各挂一对监听器 + 各自读 localStorage」
 * 改成模块级单快照 + useSyncExternalStore。首页首屏有 15 张 NoteCard 同时挂载，
 * 旧实现 = 30 个 window 监听器 + 30 次 localStorage 读取；现在无论多少卡片，
 * 全局只有一对监听器、事件到达时只读一次存储。对外 API 与渲染语义不变
 * （服务端/水合首帧仍为空态，订阅后取本地真值）。
 */
import { useCallback, useSyncExternalStore } from "react";
import {
  getFavoritedPostIds,
  getLikeCount,
  getLikedPostIds,
  toggleFavoritePost,
  toggleLikePost,
} from "@/lib/api/interactions";
import { applyPostLikeCountChange, POST_LIKE_COUNT_CHANGE } from "@/lib/api/interactions";
import { INTERACTION_EVENT } from "@/lib/config";

export interface InteractionState {
  /** 已喜欢（点赞）的帖子 ID */
  liked: string[];
  /** 已收藏的帖子 ID */
  favorited: string[];
}

const EMPTY: InteractionState = { liked: [], favorited: [] };

/** 读取全量互动状态（SSR 安全：服务端返回空状态） */
export function readInteractions(): InteractionState {
  return {
    liked: getLikedPostIds(),
    favorited: getFavoritedPostIds(),
  };
}

/* 模块级快照：只有一个真相源，所有 useInteractions 消费同一份 */
let snapshot: InteractionState = EMPTY;
let likedIds = new Set<string>();
const listeners = new Set<() => void>();

function readSnapshot() {
  snapshot = readInteractions();
  likedIds = new Set(snapshot.liked);
}

function refreshSnapshot() {
  readSnapshot();
  for (const listener of listeners) listener();
}

/** storage 事件：别的标签页改了计数/互动时同步（只在有订阅者时挂一次） */
function onStorage(event: StorageEvent) {
  if (event.key === POST_LIKE_COUNT_CHANGE) applyPostLikeCountChange(event.newValue);
  refreshSnapshot();
}

let windowBound = false;
function bindWindowListeners() {
  if (windowBound || typeof window === "undefined") return;
  windowBound = true;
  window.addEventListener(INTERACTION_EVENT, refreshSnapshot);
  window.addEventListener("storage", onStorage);
}
function unbindWindowListenersIfIdle() {
  if (!windowBound || listeners.size > 0 || typeof window === "undefined") return;
  windowBound = false;
  window.removeEventListener(INTERACTION_EVENT, refreshSnapshot);
  window.removeEventListener("storage", onStorage);
}

function subscribe(listener: () => void) {
  const first = listeners.size === 0;
  listeners.add(listener);
  if (first) {
    /* 从「无订阅者」恢复时重读一次：期间别的标签页可能改过存储，
       而监听器是随订阅者挂/摘的（此时没有任何事件能通知到我们）。 */
    readSnapshot();
  }
  bindWindowListeners();
  return () => {
    listeners.delete(listener);
    unbindWindowListenersIfIdle();
  };
}

/** 卡片只订阅本帖的两个原始值。计数可能单独回拉，不能只看是否点赞。 */
export function usePostLike(id: string, fallback: number) {
  const liked = useSyncExternalStore(subscribe, () => likedIds.has(id), () => false);
  const count = useSyncExternalStore(subscribe, () => getLikeCount(id, fallback), () => fallback);
  return { liked, count };
}

/** 每次切换只广播一次：模块快照立即刷新，其它消费方由事件驱动重读 */
function broadcast() {
  window.dispatchEvent(new Event(INTERACTION_EVENT));
}

/**
 * 互动状态 Hook：
 * - 服务端/水合首帧固定空状态（保证 SSR/CSR 水合一致），订阅后读本地记录；
 * - 订阅同页广播与跨标签页 storage 事件，任何一处切换全站联动；
 * - toggleLike / toggleFavorite 返回切换后的最新状态，便于就地更新计数。
 */
export function useInteractions() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);

  const toggleLike = useCallback((postId: string): boolean => {
    const nowLiked = toggleLikePost(postId);
    broadcast();
    return nowLiked;
  }, []);

  const toggleFavorite = useCallback((postId: string): boolean => {
    const nowFav = toggleFavoritePost(postId);
    broadcast();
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
