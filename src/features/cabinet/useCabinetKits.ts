"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { cabinetKitReferences } from "@/lib/api/cabinet";
import { readLinks } from "./kitLinks";
import { activeKitIds } from "@/lib/kitMarket";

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
