"use client";

import { IconChevronRight } from "@/components/ui/Icons";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { cabinetKitReferences } from "@/lib/api/cabinet";
import { readLinks } from "@/features/cabinet/kitLinks";
import { fitLabel } from "@/lib/modPartFits";
import { activeKitIds, kitUrl } from "@/lib/kitMarket";
import type { Kit } from "@/lib/types";

const empty = new Set<string>();
export async function ownedKitIds(uid: string) {
  const models = await cabinetKitReferences(uid);
  const links = readLinks(uid);
  for (const model of models) if (model.kitId) links.set(model.id, model.kitId);
  return activeKitIds(links, models);
}

export function useCabinetKits() {
  return useCabinetKitState().ids;
}

export function useCabinetKitState() {
  const { user } = useAuth();
  const uid = user?.id;
  const [result, setResult] = useState<{ uid: string; ids: Set<string> }>();
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    ownedKitIds(uid).then(ids => {
      if (alive) setResult({ uid, ids });
    }).catch(() => { if (alive) setResult({ uid, ids: empty }); });
    return () => { alive = false; };
  }, [uid]);
  return result && result.uid === uid ? { ids: result.ids, ready: true } : { ids: empty, ready: !uid };
}

export function KitEntries({ kits, fitText, fitScopes }: { kits: Kit[]; fitText?: string; fitScopes?: string[] }) {
  const owned = useCabinetKits();
  return (
    <section className="lm-part-fit" aria-label="适配机体">
      <h2 className="lm-section-title">适配机体</h2>
      {fitText && <p>设计师说明 · {fitText}</p>}
      {fitScopes?.map(scope => (
        <Link key={scope} className="lm-kit-row" href={kitUrl(scope)}>
          {fitLabel(scope)}<IconChevronRight size={14} />
        </Link>
      ))}
      {kits.map(kit => (
        <div key={kit.id} className="lm-part-fit__item">
          <div className="lm-part-fit__model">
            <strong>{kit.name}</strong>
            <span>{[kit.brand, kit.grade !== "other" && kit.grade, kit.scale, kit.version].filter(Boolean).join(" · ")}</span>
            {owned.has(kit.id) && <small>展柜已关联</small>}
          </div>
          <div className="lm-part-fit__links">
            <Link href={"/kits/" + encodeURIComponent(kit.id)} aria-label={"模型档案：" + kit.name}>模型档案<IconChevronRight size={14} /></Link>
            <Link href={kitUrl(kit.id)} aria-label={kit.name + "的同款改件"}>同款改件<IconChevronRight size={14} /></Link>
          </div>
        </div>
      ))}
    </section>
  );
}
