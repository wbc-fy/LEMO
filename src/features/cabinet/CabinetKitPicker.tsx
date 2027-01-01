"use client";

import { siteKit } from "@lemo/cabinet/links";
import Link from "next/link";
import { useState } from "react";
import { IconBuild, IconChevronRight, IconPuzzle } from "@/components/ui/Icons";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import KitSelector from "@/features/modparts/KitSelector";
import { bindCabinetKit } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/kits/search";
import { productTags } from "@/lib/collectionTags";
import { kitUrl } from "@/lib/kitMarket";
import type { OwnedModel } from "@/lib/types";
import { clearKitLink, readLinks } from "./kitLinks";

export function CabinetKitPicker({ model, onUpdated }: { model: OwnedModel; onUpdated?: (item: OwnedModel) => void }) {
  const owned = useCabinetKits();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const legacy = readLinks(model.ownerId).get(model.id);
  const id = model.kitId ?? legacy ?? "";
  async function bind(value: string) {
    if (busy) return;
    setBusy(true);
    try {
      const [nextKit] = value ? await kitsByIds([value]) : [];
      if (value && !nextKit) throw new Error("型号不存在");
      const next = nextKit && !siteKit(value) ? productTags(nextKit) : undefined;
      const updated = await bindCabinetKit(model, value, next && { brand: next.brand, productLine: next.productLine });
      onUpdated?.(updated);
      clearKitLink(model.ownerId, model.id);
      setFailed(false);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return (
    <div className="lm-kit-picker">
      {id ? (
        <div className="lm-kit-trigger">
          <Link className="lm-kit-open" href={"/kits/" + encodeURIComponent(id)}>
            <IconBuild size={18} /><strong>关联机体</strong>
          </Link>
        </div>
      ) : (
        <KitSelector allowSiteKits label="关联机体" owned={owned} value={[]} onChange={ids => void bind(ids[0] ?? "")} />
      )}
      {busy && <span role="status">保存中…</span>}
      {failed && <span role="alert">关联未完成，请刷新藏品后重试</span>}
      {legacy && !model.kitId && <button className="lm-btn lm-btn--soft" onClick={() => void bind(legacy)}>确认原本机关联</button>}
      <Link className="lm-kit-row" href={kitUrl(id || model.productLine || "")}>
        <IconPuzzle size={18} /><span>{id || model.productLine ? "查看适配改件" : "浏览改件市场"}</span><IconChevronRight size={16} />
      </Link>
    </div>
  );
}
