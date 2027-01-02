"use client";

import { IconChevronRight } from "@/components/ui/Icons";
import Link from "next/link";
import { useCabinetKits } from "@/features/cabinet/useCabinetKits";
import { fitLabel } from "@/lib/modPartFits";
import { kitUrl } from "@/lib/kitMarket";
import type { Kit } from "@/lib/types";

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
