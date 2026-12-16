"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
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
