"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listModTagsByLegacy } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { getPublishedModPartsByIds } from "@/lib/api/modparts";
import { tagHref } from "@/lib/siteTags";
import { isFitScope } from "@/lib/modPartFits";
import { apiConfig } from "@/lib/config";
import type { Kit, OwnedModel } from "@/lib/types";
import s from "./tags.module.css";

// 规格与外观标签跟随型号，避免把模型库更新前的旧标签写进用户的自定义标签。
export function useKitLabels(kit?: Kit) {
  const id = kit?.id;
  const [appearance, setAppearance] = useState<{ id: string; labels: string[] }>();
  useEffect(() => {
    if (!id || apiConfig.backend === "mock") return;
    let active = true;
    void Promise.all([import("@/features/kitTags/shared"), import("@/lib/kitTags/model")])
      .then(async ([{ load, label }, { usable }]) => {
        const { items } = await load({ id });
        const row = items.find(item => item.kitId === id);
        if (active && row) setAppearance({ id, labels: row.tags.filter(usable).map(t => label(t.tagId)) });
      }).catch(() => { /* 外观资料暂不可用时仍保留基础规格 */ });
    return () => { active = false; };
  }, [id]);
  if (!kit) return [];
  return [...new Set([kit.productType, kit.grade !== "other" ? kit.grade : "", kit.scale, kit.productNo,
    ...(appearance?.id === kit.id ? appearance.labels : [])].filter((v): v is string => !!v))];
}

function useTagData(kitId: string, partIds: string[], marketIds: string[]) {
  const [kit, setKit] = useState<Kit>();
  const [names, setNames] = useState<Record<string, string>>({});
  const parts = JSON.stringify(partIds);
  const market = JSON.stringify(marketIds);
  useEffect(() => {
    let active = true;
    function add(rows: [string, string][]) {
      if (active) setNames(prev => ({ ...prev, ...Object.fromEntries(rows) }));
    }
    if (kitId) kitsByIds([kitId]).then(rows => {
      if (active) setKit(rows[0]);
      add(rows.map(k => [k.id, k.name]));
    }).catch(() => {});
    if (parts !== "[]") getPublishedModPartsByIds(JSON.parse(parts)).then(rows => add(rows.map(p => [p.id, p.title]))).catch(() => {});
    if (market !== "[]") import("@/features/modparts/MarketParts").then(m =>
      add(m.marketByIds(JSON.parse(market)).map(p => [m.marketKey(p), p.title]))).catch(() => {});
    return () => { active = false; };
  }, [kitId, parts, market]);
  return { names, kit: kit?.id === kitId ? kit : undefined };
}

export function useTagNames(kitId: string, partIds: string[], marketIds: string[]) {
  return useTagData(kitId, partIds, marketIds).names;
}

type TaggedItem = Pick<OwnedModel, "id" | "brand" | "productLine" | "kitId" | "marketPartIds"> & { modPartIds?: string[]; ownerId?: string };

export default function CollectionTagLinks({ model, loadParts = false }: { model: TaggedItem; loadParts?: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const parts = model.modPartIds ?? ids;
  const market = model.marketPartIds ?? [];
  const { names, kit } = useTagData(model.kitId ?? "", parts, market);
  const labels = useKitLabels("modelName" in model ? kit : undefined);
  useEffect(() => {
    let active = true;
    if (loadParts) listModTagsByLegacy(model.id, false, model.ownerId).then(rows => {
      if (active) setIds(rows.map(t => t.modPartId).filter(Boolean));
    }).catch(() => {});
    return () => { active = false; };
  }, [model.id, model.ownerId, loadParts]);
  const line = model.productLine && isFitScope(model.productLine) ? model.productLine : "";
  if (!model.brand && !line && !model.kitId && !parts.length && !market.length) return null;
  return <div className={s.links} aria-label="站内标签">
    {model.brand && <Link href={tagHref("brand", model.brand)}>#{model.brand}</Link>}
    {line && <Link href={tagHref("line", line)}>#{line.split(" · ")[1]}</Link>}
    {model.kitId && <Link href={tagHref("kit", model.kitId)}>#{names[model.kitId] || "型号资料"}</Link>}
    {labels.map(text => <span className="lm-meta" key={text}>#{text}</span>)}
    {parts.map(id => names[id] && <Link key={id} href={tagHref("part", id)}>#{names[id]}</Link>)}
    {market.map(id => names[id] && <Link key={id} href={tagHref("market", id)}>#{names[id]}</Link>)}
  </div>;
}
