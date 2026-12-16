"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listModTagsByLegacy } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { getPublishedModPartsByIds } from "@/lib/api/modparts";
import { kitUrl } from "@/lib/kitMarket";
import { isFitScope } from "@/lib/modPartFits";
import type { OwnedModel } from "@/lib/types";
import s from "./tags.module.css";

export function useTagNames(kitId: string, partIds: string[], marketIds: string[]) {
  const [names, setNames] = useState<Record<string, string>>({});
  const parts = JSON.stringify(partIds);
  const market = JSON.stringify(marketIds);
  useEffect(() => {
    let active = true;
    function add(rows: [string, string][]) {
      if (active) setNames(prev => ({ ...prev, ...Object.fromEntries(rows) }));
    }
    if (kitId) kitsByIds([kitId]).then(rows => add(rows.map(k => [k.id, k.name]))).catch(() => {});
    if (parts !== "[]") getPublishedModPartsByIds(JSON.parse(parts)).then(rows => add(rows.map(p => [p.id, p.title]))).catch(() => {});
    if (market !== "[]") import("@/features/modparts/MarketParts").then(m =>
      add(m.marketByIds(JSON.parse(market)).map(p => [m.marketKey(p), p.title]))).catch(() => {});
    return () => { active = false; };
  }, [kitId, parts, market]);
  return names;
}

export default function CollectionTagLinks({ model, loadParts = false }: { model: OwnedModel; loadParts?: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const [offers, setOffers] = useState<{ href: string; name: string; via: boolean }[]>([]);
  const names = useTagNames(model.kitId ?? "", ids, []);
  const market = JSON.stringify(model.marketPartIds ?? []);
  useEffect(() => {
    let active = true;
    if (loadParts) listModTagsByLegacy(model.id).then(rows => {
      if (active) setIds(rows.map(t => t.modPartId).filter(Boolean));
    }).catch(() => {});
    if (market === "[]") setOffers([]);
    else import("@/features/modparts/MarketParts").then(m => {
      if (active) setOffers(m.marketByIds(JSON.parse(market)).map(p => ({
        href: m.marketHref(p), name: p.title, via: !!p.via,
      })));
    }).catch(() => {});
    return () => { active = false; };
  }, [model.id, loadParts, market]);
  const line = model.productLine && isFitScope(model.productLine) ? model.productLine : "";
  if (!line && !model.kitId && !ids.length && !offers.length) return null;
  return <div className={s.links} aria-label="站内标签">
    {line && <Link href={kitUrl(line)}>#{line.split(" · ")[1]}</Link>}
    {model.kitId && <Link href={"/kits/" + encodeURIComponent(model.kitId)}>#{names[model.kitId] || "型号资料"}</Link>}
    {ids.map(id => names[id] && <Link key={id} href={"/mod-parts/" + encodeURIComponent(id)}>#{names[id]}</Link>)}
    {offers.map(o => <a key={o.href} href={o.href} target="_blank" rel={o.via ? "noopener noreferrer nofollow sponsored" : "noopener noreferrer nofollow"}>
      #{o.name} · {o.via ? "淘宝中转，可能含推广" : "商品页"} ↗
    </a>)}
  </div>;
}
