"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { IconBell, IconChevronRight, IconHeart } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { siteKit } from "@lemo/cabinet/links";
import { modelBrands } from "@/lib/modelBrands.mjs";
import type { Kit } from "@/lib/types";
import { wishFor } from "@/lib/kitWatch";
import { releaseKey } from "@/lib/kitReleases";
import { followedIds, useKitWatch, useReleases, useWatchUpdates } from "./useKitWatch";
import s from "./watch.module.css";

export function FollowBrand({ brand, state, detail }: { detail?: boolean; brand: string; state: ReturnType<typeof useKitWatch> }) {
  const { key, watch, save } = state;
  const following = watch.brands.some(b => b.name === brand);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, [key, brand]);
  async function toggle() {
    const token = ++request.current;
    setBusy(true);
    try {
      const seen = following ? [] : await followedIds(brand, !key.endsWith(".guest"));
      if (request.current !== token) return;
      const ok = save(prev => {
        const rest = prev.brands.filter(b => b.name !== brand);
        return { ...prev, brands: following ? rest : [...rest, { name: brand, seen }] };
      });
      if (ok) toast.show(following ? "已取消追踪" : "已追踪" + brand + "，新收录时在首页提醒", "success");
    } catch {
      if (request.current === token) toast.show("厂商资料暂不可用，请稍后重试", "error");
    } finally { setBusy(false); }
  }
  return <button type="button" title={following ? "取消追踪" : "追踪厂商新品"} className={detail ? s.brandAction : s.follow} disabled={!key || busy} aria-pressed={following}
    aria-label={(following ? "取消追踪" : "追踪") + brand} onClick={toggle}>
    {busy ? "保存中…" : detail ? (following ? "✓ 已追踪" : "＋ 追踪厂商") : following ? "✓ " + brand : "＋ " + brand}
  </button>;
}

export function WishButton({ kit }: { kit: Kit }) {
  const state = useKitWatch();
  const { watch, key, toggle } = state;
  const feed = useReleases(watch.wishes.some(w=>!!w.release));
  const item = feed.entries?.find(row=>row.kitId===kit.id);
  const wished = !!wishFor(watch,kit.id,item && releaseKey(item));
  return <div className={s.productActions}>
    <button type="button" disabled={!key} aria-pressed={wished} onClick={() => toggle(kit,item)}>
      <IconHeart size={18} filled={wished} />{wished ? "已加入" : "想买"}
    </button>
    {kit.brand && (modelBrands.includes(kit.brand) || siteKit(kit.id)) && <FollowBrand detail key={key} brand={kit.brand} state={state} />}
    <Link aria-label="想买清单" href="/kits/watch">清单 <IconChevronRight size={14} /></Link>
  </div>;
}

export function WatchNotice() {
  const { updates } = useWatchUpdates();
  const { alerts, fresh, changes } = updates;
  if (!alerts.length && !fresh.length && !changes.length) return null;
  const first = alerts[0];
  return <Link className={s.notice} href="/kits/watch">
    <IconBell size={18} />
    <span className="lm-ellipsis-1">{changes.length ? changes[0].name+" · "+changes[0].label : first ? first.label + " · " + first.kit.name : fresh[0].brand + " · " + fresh[0].name}</span>
    <strong>{changes.length + alerts.length + fresh.length} 条动态</strong><IconChevronRight size={14} />
  </Link>;
}
