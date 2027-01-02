"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { catalogAccess } from "@/lib/edition/access";
import { siteKitBatch } from "@/lib/api/kits/catalog";
import { originalPartName } from "@/lib/api/cabinet/modTags";
import { retainedLink, siteKit, siteLink, unavailable } from "@lemo/cabinet/links";
import { listModTagsByLegacy } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/kits/search";
import { getPublishedModPartsByIds } from "@/lib/api/modparts";
import { tagHref } from "@/lib/siteTags";
import { isFitScope } from "@/lib/modPartFits";
import { apiConfig, domesticOrigin } from "@/lib/config";
import type { Kit, OwnedModel } from "@/lib/types";
import s from "./tags.module.css";

const StandaloneActions = dynamic(() => import("./SameKit").then(m => m.SameKitActions));

// 规格与外观标签跟随型号，避免把模型库更新前的旧标签写进用户的自定义标签。
export function useKitLabels(kit?: Kit) {
  const id = kit?.id;
  const [appearance, setAppearance] = useState<{ kit: Kit; labels: string[] }>();
  useEffect(() => {
    if (!kit || !id || apiConfig.backend === "mock") return;
    let active = true;
    void Promise.all([import("@/features/kitTags/shared"), import("@/lib/kitTags/model")])
      .then(async ([{ load, label }, { usable }]) => {
        const { items } = await load({ id });
        const row = items.find(item => item.kitId === id);
        if (active && row) setAppearance({ kit, labels: row.tags.filter(usable).map(t => label(t.tagId)) });
      }).catch(() => { /* 外观资料暂不可用时仍保留基础规格 */ });
    return () => { active = false; };
  }, [id, kit]);
  if (!kit) return [];
  return [...new Set([kit.productType, kit.grade !== "other" ? kit.grade : "", kit.scale, kit.productNo,
    ...(appearance?.kit === kit ? appearance.labels : [])].filter((v): v is string => !!v))];
}

function useTagData(kitId: string, partIds: string[], marketIds: string[], cabinet: boolean) {
  const [kit, setKit] = useState<Kit>();
  const [names, setNames] = useState<Record<string, string>>({});
  const parts = JSON.stringify(partIds);
  const market = JSON.stringify(marketIds);
  useEffect(() => {
    let active = true;
    setNames({});
    function add(rows: [string, string][]) {
      if (active) setNames(prev => ({ ...prev, ...Object.fromEntries(rows) }));
    }
    if (kitId) kitsByIds([kitId]).then(rows => {
      if (active) setKit(rows[0]);
      add(rows.map(k => [k.id, k.name]));
    }).catch(() => {});
    const selected: string[] = JSON.parse(parts);
    // 只有展柜跨库使用带来源的改件编号，帖子仍然保存本站原始 ID。
    const paired = catalogAccess.siteCatalog && cabinet;
    const scoped = selected.filter(id => !retainedLink(id) && !siteKit(id) && paired === siteLink(id));
    if (scoped.length) getPublishedModPartsByIds(scoped.map(id => id.replace(/^part:/, "")))
      .then(rows => add(rows.map(p => [(paired ? "part:" : "") + p.id, p.title]))).catch(() => {});
    if (catalogAccess.siteCatalog) for (const id of selected.filter(id => retainedLink(id) && id.startsWith("local:"))) {
      // 仅匿名读取国内已公开的标题，不能把国际凭据带到国内目录。
      void originalPartName(id).then(title => { if (title) add([[id,title]]); }).catch(() => {});
    }
    if (market !== "[]") import("@/features/modparts/MarketParts").then(m =>
      add(m.marketByIds(JSON.parse(market)).map(p => [m.marketKey(p), p.title]))).catch(() => {});
    return () => { active = false; };
  }, [kitId, parts, market, cabinet]);
  const loadNames = useCallback(async () => {
    const ids = (JSON.parse(parts) as string[]).filter(id => siteKit(id) && siteLink(id));
    return (await siteKitBatch(ids)).map(row => ({ ...row, name:row.title }));
  }, [parts]);
  const authorized = useSiteCatalog(catalogAccess.siteCatalog && partIds.some(siteKit) ? loadNames : null);
  const siteNames = authorized ? Object.fromEntries(authorized.map(row => [row.id, row.name])) : {};
  return { names: { ...names, ...siteNames }, kit: kitId ? (kit?.id === kitId ? kit : undefined) : authorized?.[0] };
}

export function useTagNames(kitId: string, partIds: string[], marketIds: string[], cabinet = false) {
  return useTagData(kitId, partIds, marketIds, cabinet).names;
}

type TaggedItem = Pick<OwnedModel, "id" | "brand" | "productLine" | "kitId" | "marketPartIds"> & { modPartIds?: string[]; ownerId?: string };

export default function CollectionTagLinks({ model, loadParts = false, picker, renderSameKit }: {
  model: TaggedItem; loadParts?: boolean; picker?: React.ReactNode; renderSameKit?: (kit:Kit)=>React.ReactNode;
}) {
  const [ids, setIds] = useState<string[]>();
  // 独立展品页的首屏只持有匿名占位，授权后按本人会话补读公开关系。
  const standalone = !loadParts && !!model.ownerId && "modelName" in model;
  const readLinks = useCallback(async () => {
    const rows = await listModTagsByLegacy(model.id, false, model.ownerId);
    return rows.map(t => t.modPartId).filter(Boolean);
  }, [model.id, model.ownerId]);
  const authorized = useSiteCatalog(catalogAccess.siteCatalog && standalone ? readLinks : null);
  const parts = authorized ?? model.modPartIds ?? ids ?? [];
  const market = model.marketPartIds ?? [];
  const { names, kit } = useTagData(model.kitId ?? "", parts, market, loadParts || "modelName" in model);
  const labels = useKitLabels("modelName" in model ? kit : undefined);
  useEffect(() => {
    let active = true;
    if (loadParts) listModTagsByLegacy(model.id, !!picker, model.ownerId).then(rows => {
      if (active) setIds(rows.map(t => t.modPartId).filter(Boolean));
    }).catch(() => {});
    return () => { active = false; };
  }, [model.id, model.ownerId, loadParts, !!picker]);
  const line = model.productLine && isFitScope(model.productLine) ? model.productLine : "";
  // 关系尚未查清或已有本站型号时不显示旧版快捷绑定，换型号仍走完整编辑器。
  const quick = (model.modPartIds || ids) && !parts.some(id => siteKit(id) || id.startsWith("hidden-kit:")) ? picker : null;
  if (!model.brand && !line && !model.kitId && !parts.length && !market.length) return quick ?? null;
  return <>{kit && (renderSameKit ? renderSameKit(kit) : standalone && <StandaloneActions kit={kit} />)}{quick}<div className={s.links} aria-label="站内标签">
    {model.brand && <Link href={tagHref("brand", model.brand)}>#{model.brand}</Link>}
    {line && <Link href={tagHref("line", line)}>#{line.split(" · ")[1]}</Link>}
    {model.kitId && <Link href={tagHref("kit", model.kitId)}>#{names[model.kitId] || "型号资料"}</Link>}
    {labels.map(text => <span className="lm-meta" key={text}>#{text}</span>)}
    {parts.map(id => id.startsWith("local:") && retainedLink(id) && names[id]
      ? <a key={id} href={domesticOrigin + "/mod-parts/" + id.slice(6)} referrerPolicy="no-referrer">#{names[id]}</a>
      : retainedLink(id)
      ? <span key={id} className="lm-meta">{id.startsWith("hidden") ? unavailable : "原站改件关联"}</span>
      : siteKit(id) ? catalogAccess.siteCatalog && names[id]
        ? <Link key={id} prefetch={false} href={tagHref("kit", id)}>#{names[id]}</Link>
        : <span key={id} className="lm-meta">型号暂不可查看</span>
      : names[id] && <Link key={id} href={tagHref("part", id.replace(/^part:/, ""))}>#{names[id]}</Link>)}
    {market.map(id => names[id] && <Link key={id} href={tagHref("market", id)}>#{names[id]}</Link>)}
  </div></>;
}
