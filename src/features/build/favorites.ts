"use client";

/**
 * 预拼装型号收藏（星标）—— 本地优先读写 + 跨组件事件同步。
 * 模式对齐帖子收藏（lib/interactions.ts + lib/api/interactions.ts）：
 * 写后广播自定义事件，hook 订阅刷新，列表筛选与卡片星标即时联动；
 * 区别：首版无后端集合，先不写穿（接入后在此补 sync 调用，组件层零改动）。
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { assemblyKey } from "@lemo/assembly/sessions";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { storageKeys } from "@/lib/config";
import { storageGet, storageSet } from "@/lib/utils";

/** 收藏变更广播事件名 */
const FAVORITES_EVENT = "lemo:build-favorites";

function subscribe(notify: () => void) {
  return pb().authStore.onChange(notify);
}

export function useBuildOwner() {
  return useSyncExternalStore(subscribe, sessionUserId, () => null);
}

function favoriteKey() {
  return assemblyKey(storageKeys.buildFavorites, sessionUserId());
}

/** 读取已收藏的型号 id 列表（SSR 安全：服务端返回空数组） */
export function getFavoriteModelIds(): string[] {
  return storageGet<string[]>(favoriteKey(), []);
}

/** 切换收藏状态，返回切换后是否已收藏 */
export function toggleFavoriteModel(modelId: string): boolean {
  const favs = getFavoriteModelIds();
  const isFav = favs.includes(modelId);
  storageSet(favoriteKey(), isFav ? favs.filter((id) => id !== modelId) : [...favs, modelId]);
  window.dispatchEvent(new Event(FAVORITES_EVENT));
  return !isFav;
}

/** 管理列表明确移除当前设备上的收藏，重复执行不反转状态。 */
export function removeFavoriteModel(modelId: string): void {
  const ids = getFavoriteModelIds();
  if (ids.includes(modelId) && !storageSet(favoriteKey(), ids.filter((id) => id !== modelId))) {
    throw new Error("本机收藏写入失败");
  }
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

/**
 * 收藏状态 Hook：首帧空（水合安全），挂载后读取；订阅同页广播与跨标签页 storage。
 * 列表页（我的收藏筛选）与每张型号卡（星标）各自挂载一份即自动联动。
 */
export function useModelFavorites() {
  const owner = useBuildOwner();
  const [saved, setSaved] = useState<{ owner: string | null; ids: string[] }>();
  const favorites = saved?.owner === owner ? saved.ids : [];

  useEffect(() => {
    const refresh = () => setSaved({ owner: sessionUserId(), ids: getFavoriteModelIds() });
    refresh();
    window.addEventListener(FAVORITES_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(FAVORITES_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [owner]);

  const toggle = useCallback((modelId: string) => {
    if (owner === sessionUserId()) toggleFavoriteModel(modelId);
  }, [owner]);

  return {
    owner, favorites,
    isFavorite: (id: string) => favorites.includes(id),
    toggle,
  };
}
