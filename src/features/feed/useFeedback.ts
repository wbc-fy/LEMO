"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { profile, savesSearches, tuning, visitsFor } from "@/lib/discovery";
import { getFavoritedPostIds } from "@/lib/api/interactions";
import type { FeedContext } from "./recommend";
import { useToast } from "@/components/ui/Toast";
import { feedbackKey, readFeedback, emptyFeedback, type Feedback } from "./feedback";

const subscribe = (notify: () => void) => pb().authStore.onChange(notify);
export function useFeedback() {
  const id = useSyncExternalStore(subscribe, sessionUserId, () => null);
  const key = feedbackKey(id);
  const toast = useToast();
  const [state, setState] = useState<{ key: string; data: Feedback; undo?: Feedback }>();
  const data = state?.key === key ? state.data : emptyFeedback;
  useEffect(() => {
    const sync = () => setState({ key, data: readFeedback(key) });
    const storage = (event: StorageEvent) => { if (!event.key || event.key === key) sync(); };
    sync();
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, [key]);
  function save(next: Feedback, allowUndo = true) {
    if (sessionUserId() !== id) return;
    try {
      if (next === emptyFeedback) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
      setState({ key, data: next, undo: allowUndo ? data : undefined });
      toast.show(allowUndo ? "已调整本机推荐" : "已撤销调整", "success");
    } catch { toast.show("本机存储受限，未保存反馈", "error"); }
  }
  const previous = state?.key === key ? state.undo : undefined;
  return { data, save, undo: previous ? () => save(previous, false) : undefined };
}

// 浏览期间冻结偏好与种子，加载下一页不会重排上一页。
export function useDiscovery() {
  const owner = useSyncExternalStore(subscribe, sessionUserId, () => null);
  const [state, setState] = useState<{ owner: string | null; context: FeedContext }>();
  useEffect(() => {
    let active = true;
    const context: FeedContext = {
      seed: crypto.getRandomValues(new Uint32Array(1))[0], weights: tuning(),
      interests: profile(savesSearches() ? visitsFor(owner) : [], Date.now()),
      favorites: new Set(getFavoritedPostIds()),
    };
    setState({ owner, context });
    if (owner) void import("@/lib/api/discoveryFollows").then(api => api.listFollowingIds(owner)).then(ids => {
      if (active) setState({ owner, context: { ...context, follows: new Set(ids) } });
    }).catch(() => {});
    return () => { active = false; };
  }, [owner]);
  return state?.owner === owner ? state.context : undefined;
}
