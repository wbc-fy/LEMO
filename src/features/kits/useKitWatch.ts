"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { useToast } from "@/components/ui/Toast";
import { watchedKits } from "@/lib/api/modparts/kitSearch";
import { parseWatch, today, watchUpdates, type Watch } from "@/lib/kitWatch";
import type { Kit } from "@/lib/types";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("lemo-watch", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("lemo-watch", refresh);
  };
}

export function useKitWatch() {
  const { user, ready } = useAuth();
  const key = ready ? "lemo.watch.v1." + (user ? "user." + user.id : "guest") : "";
  const toast = useToast();
  const snapshot = useCallback(() => {
    try { return key ? localStorage.getItem(key) : null; } catch { return null; }
  }, [key]);
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const watch = useMemo(() => parseWatch(raw), [raw]);

  function save(change: (previous: Watch) => Watch) {
    if (!key) return false;
    try {
      localStorage.setItem(key, JSON.stringify(change(parseWatch(snapshot()))));
      window.dispatchEvent(new Event("lemo-watch"));
      return true;
    } catch {
      toast.show("无法保存，请检查浏览器存储空间", "error");
      return false;
    }
  }
  function toggle(kit: Kit) {
    const exists = watch.wishes.some(w => w.id === kit.id);
    const ok = save(prev => {
      const rest = prev.wishes.filter(w => w.id !== kit.id);
      return {
        ...prev,
        wishes: exists ? rest : [{ id: kit.id, name: kit.name, remind: true, since: today() }, ...rest],
        read: prev.read.filter(k => !k.startsWith(kit.id + "/")),
      };
    });
    if (ok) toast.show(exists ? "已移出想买清单" : "已加入本机想买清单", "success");
  }
  return { watch, key, save, toggle };
}

export function useWatchUpdates() {
  const state = useKitWatch();
  const { key, watch } = state;
  const query = JSON.stringify([watch.brands.map(b => b.name), watch.wishes.map(w => w.id)]);
  const identity = JSON.stringify([key, query]);
  const empty = !watch.brands.length && !watch.wishes.length;
  const [data, setData] = useState<{ identity: string; rows: Kit[]; failed: boolean }>();
  const [tick, setTick] = useState(0);
  const [day, setDay] = useState(() => today());
  useEffect(() => {
    if (!key || empty) return;
    let live = true;
    const [brands, ids] = JSON.parse(query);
    watchedKits(brands, ids).then(rows => {
      if (live) setData({ identity, rows, failed: false });
    }).catch(() => {
      if (live) setData({ identity, rows: [], failed: true });
    });
    const update = () => { setDay(today()); setTick(t => t + 1); };
    const timer = setInterval(() => setDay(today()), 60000);
    window.addEventListener("focus", update);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [key, empty, identity, query, tick, day]);
  const current = data?.identity === identity ? data : undefined;
  const updates = useMemo(() => watchUpdates(watch, current?.rows ?? [], day), [watch, current, day]);
  return { ...state, updates, day, retry: () => setTick(t => t + 1), failed: current?.failed,
    loading: !key || (!current && !empty) };
}
