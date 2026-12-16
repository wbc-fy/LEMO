"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listModTagsByLegacy } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { getPublishedModPartsByIds } from "@/lib/api/modparts";
import { tagHref } from "@/lib/siteTags";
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

type TaggedItem = Pick<OwnedModel, "id" | "brand" | "productLine" | "kitId" | "marketPartIds"> & { modPartIds?: string[] };

export default function CollectionTagLinks({ model, loadParts = false }: { model: TaggedItem; loadParts?: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const parts = model.modPartIds ?? ids;
  const market = model.marketPartIds ?? [];
  const names = useTagNames(model.kitId ?? "", parts, market);
  useEffect(() => {
    let active = true;
    if (loadParts) listModTagsByLegacy(model.id).then(rows => {
      if (active) setIds(rows.map(t => t.modPartId).filter(Boolean));
    }).catch(() => {});
    return () => { active = false; };
  }, [model.id, loadParts]);
  const line = model.productLine && isFitScope(model.productLine) ? model.productLine : "";
  if (!model.brand && !line && !model.kitId && !parts.length && !market.length) return null;
  return <div className={s.links} aria-label="站内标签">
    {model.brand && <Link href={tagHref("brand", model.brand)}>#{model.brand}</Link>}
    {line && <Link href={tagHref("line", line)}>#{line.split(" · ")[1]}</Link>}
    {model.kitId && <Link href={tagHref("kit", model.kitId)}>#{names[model.kitId] || "型号资料"}</Link>}
    {parts.map(id => names[id] && <Link key={id} href={tagHref("part", id)}>#{names[id]}</Link>)}
    {market.map(id => names[id] && <Link key={id} href={tagHref("market", id)}>#{names[id]}</Link>)}
  </div>;
}
