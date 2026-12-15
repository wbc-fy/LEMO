"use client";

import { IconChevronRight, IconPuzzle } from "@/components/ui/Icons";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { cabinetKitReferences } from "@/lib/api/cabinet";
import KitSelector, { useKitRecords } from "./KitSelector";
import { activeKitIds, kitLabel, kitUrl } from "@/lib/kitMarket";
import type { Kit } from "@/lib/types";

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
  const { user } = useAuth();
  const uid = user?.id;
  const [result, setResult] = useState<{ uid: string; ids: Set<string> }>();
  useEffect(() => {
    if (!uid) return;
    const links = readLinks(uid);
    if (!links.size) return;
    let alive = true;
    cabinetKitReferences(uid).then(models => {
      if (alive) setResult({ uid, ids: activeKitIds(links, models) });
    }).catch(() => { /* 展柜不可用时仍允许浏览市场 */ });
    return () => { alive = false; };
  }, [uid]);
  return result && result.uid === uid ? result.ids : empty;
}

export function CabinetKitPicker({ uid, modelId }: { uid: string; modelId: string }) {
  const owned = useCabinetKits();
  const [id, setId] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => { setId(readLinks(uid).get(modelId) ?? ""); }, [uid, modelId]);
  const [kit] = useKitRecords([id]);
  function bind(value: string) {
    const links = readLinks(uid);
    if (value) links.set(modelId, value);
    else links.delete(modelId);
    setId(value);
    try {
      localStorage.setItem(storageKey(uid), JSON.stringify([...links]));
      setFailed(false);
    } catch { setFailed(true); }
  }
  return (
    <div className="lm-kit-picker">
      <KitSelector label="关联机体" selected={kit?.id === id ? kit : undefined} owned={owned}
        value={id ? [id] : []} onChange={ids => bind(ids[0] ?? "")} />
      <span className="lm-kit-local">关联仅保存在本机</span>
      {failed && <span role="alert">本机保存失败，重新打开后请再次选择</span>}
      <Link className="lm-kit-row" href={kitUrl(id)}>
        <IconPuzzle size={18} /><span>{id ? "查看适配改件" : "浏览改件市场"}</span><IconChevronRight size={16} />
      </Link>
    </div>
  );
}

export function KitEntries({ kits }: { kits: Kit[] }) {
  const owned = useCabinetKits();
  return (
    <section aria-label="适配机体">
      <h2 className="lm-field__label">适配机体 · 查看同款改件</h2>
      {kits.map(k => (
        <Link key={k.id} className="lm-kit-row" href={kitUrl(k.id)}>
          <span>{owned.has(k.id) && <strong>展柜已关联 · </strong>}{kitLabel(k)}</span>
          <IconChevronRight size={16} />
        </Link>
      ))}
    </section>
  );
}
