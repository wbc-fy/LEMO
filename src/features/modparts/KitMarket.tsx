"use client";

import { IconBuild, IconChevronRight, IconPuzzle } from "@/components/ui/Icons";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { bindCabinetKit, cabinetKitReferences } from "@/lib/api/cabinet";
import KitSelector from "./KitSelector";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { productTags } from "@/lib/collectionTags";
import { fitLabel } from "@/lib/modPartFits";
import { activeKitIds, kitUrl } from "@/lib/kitMarket";
import type { Kit, OwnedModel } from "@/lib/types";

const storageKey = (uid: string) => "lemo.cabinet.kits.v1." + uid;

function readLinks(uid: string): Map<string, string> {
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey(uid)) ?? "[]");
    return new Map(entries.filter((pair: unknown) => Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === "string")));
  } catch {
    return new Map();
  }
}

const empty = new Set<string>();
export function useCabinetKits() {
  return useCabinetKitState().ids;
}

export function useCabinetKitState() {
  const { user } = useAuth();
  const uid = user?.id;
  const [result, setResult] = useState<{ uid: string; ids: Set<string> }>();
  useEffect(() => {
    if (!uid) return;
    const links = readLinks(uid);
    let alive = true;
    cabinetKitReferences(uid).then(models => {
      for (const m of models) if (m.kitId) links.set(m.id, m.kitId);
      if (alive) setResult({ uid, ids: activeKitIds(links, models) });
    }).catch(() => { if (alive) setResult({ uid, ids: empty }); });
    return () => { alive = false; };
  }, [uid]);
  return result && result.uid === uid ? { ids: result.ids, ready: true } : { ids: empty, ready: !uid };
}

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
      const next = nextKit && productTags(nextKit);
      const updated = await bindCabinetKit(model, value, next && { brand: next.brand, productLine: next.productLine });
      onUpdated?.(updated);
      const links = readLinks(model.ownerId);
      if (links.delete(model.id)) localStorage.setItem(storageKey(model.ownerId), JSON.stringify([...links]));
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
        <KitSelector label="关联机体" owned={owned} value={[]} onChange={ids => void bind(ids[0] ?? "")} />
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
