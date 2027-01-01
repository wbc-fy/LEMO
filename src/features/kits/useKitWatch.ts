"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { useToast } from "@/components/ui/Toast";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { siteKit } from "@lemo/cabinet/links";
import { useCatalogState } from "./useSiteCatalog";
import { kitsByIds, watchedKits } from "@/lib/api/kits/search";
import { releaseFeed } from "@/lib/api/kits/releases";
import { releaseKey, type Release } from "@/lib/kitReleases";
import { parseWatch, today, watchUpdates, wishFor, type Watch } from "@/lib/kitWatch";
import type { Kit } from "@/lib/types";

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("lemo-watch", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("lemo-watch", refresh);
  };
}

// 品牌基线与后续提醒都按同一授权范围读取。配对模式下共享目录匿名拉取，厂商条件只在本机匹配。
export async function watchedSiteRows(brands: string[], ids: string[]) {
  if (!brands.length) return kitsByIds(ids);
  const { createSiteCatalogReader } = await import("@/lib/api/cabinet/modTags");
  const rows = await createSiteCatalogReader()();
  return rows.filter(k => ids.includes(k.id) || (k.brand && brands.includes(k.brand)));
}

export async function followedIds(brand: string, signedIn: boolean) {
  const [common, local] = await Promise.all([
    watchedKits([brand], []),
    sharedAccount && signedIn ? watchedSiteRows([brand], []) : [],
  ]);
  return [...common, ...local].map(k => k.id);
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
  function toggle(kit: Kit, entry?: Release) {
    const ref = entry ? releaseKey(entry) : undefined;
    const exists = wishFor(watch,kit.id,ref);
    const id = exists?.id ?? kit.id;
    const ok = save(prev => {
      const rest = prev.wishes.filter(w => w.id !== id);
      return {
        ...prev,
        wishes: exists ? rest : [{ id, name: siteKit(id) ? "本站型号" : kit.name, remind: true, since: today(), release:ref, plan:entry?.date ?? kit.releaseDate ?? "" }, ...rest],
        read: prev.read.filter(k => !k.startsWith(id + "/")),
      };
    });
    if (ok) toast.show(exists ? "已移出想买清单" : "已加入本机想买清单", "success");
  }
  return { watch, key, save, toggle };
}

export function useReleases(active=true) {
  const [entries,setEntries]=useState<Release[]>();
  const [failed,setFailed]=useState(false);
  const [tick,setTick]=useState(0);
  useEffect(()=>{
    if(!active) return;
    let live=true;
    function load(){
      void releaseFeed().then(items=>{
        if(live){setEntries(items);setFailed(false);}
      }).catch(()=>{if(live)setFailed(true);});
    }
    load();
    const timer=setInterval(load,30*60*1000);
    window.addEventListener("focus",load);
    return ()=>{live=false;clearInterval(timer);window.removeEventListener("focus",load);};
  },[active,tick]);
  return {entries,failed,retry:()=>setTick(n=>n+1)};
}

export function useWatchUpdates(expanded = false) {
  const state = useKitWatch();
  const { key, watch } = state;
  const feed=useReleases(watch.wishes.length>0);
  const related = new Map(feed.entries?.map(row=>[releaseKey(row),row.kitId]));
  const localIds = watch.wishes.map(w=>w.id).filter(siteKit);
  const brands = watch.brands.map(b=>b.name);
  const local = JSON.stringify({brands,ids:localIds});
  const readLocal = useCallback(async () => {
    if (expanded) {
      const { createSiteCatalogReader } = await import("@/lib/api/cabinet/modTags");
      return createSiteCatalogReader()();
    }
    const {brands,ids} = JSON.parse(local);
    return watchedSiteRows(brands,ids);
  }, [local, expanded, key]);
  const catalog = useCatalogState(!sharedAccount || !key || key.endsWith(".guest") || (!expanded && !localIds.length && !brands.length) ? null : readLocal);
  const query = JSON.stringify([brands, watch.wishes.flatMap(w =>
    siteKit(w.id) ? [] : w.id===w.release ? related.get(w.id) ?? [] : [w.id])]);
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
  const updates = useMemo(() => watchUpdates(watch, [...(current?.rows ?? []), ...(catalog.value ?? [])], day, feed.entries), [watch, current, catalog.value, day, feed.entries]);
  return { ...state, updates, day, siteRows: catalog.value ?? [], retry: () => { setTick(t => t + 1); feed.retry(); catalog.retry(); }, failed: catalog.failed || catalog.status === "unauthorized" || current?.failed || feed.failed,
    loading: catalog.loading || !key || (!current && !empty) || (!!watch.wishes.length && !feed.entries && !feed.failed) };
}
