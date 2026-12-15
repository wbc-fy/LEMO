"use client";

import { createContext, useContext } from "react";
import type { KitPreviews } from "@/lib/kitPreviews";
import type { Kit } from "@/lib/types";

const Covers = createContext<KitPreviews>({});
export function KitCoverProvider({ covers, children }: { covers: KitPreviews; children: React.ReactNode }) {
  return <Covers.Provider value={covers}>{children}</Covers.Provider>;
}

export function useKitCover(kit?: Kit) {
  const covers = useContext(Covers);
  if (!kit || kit.imageUrl || kit.photos?.length) return;
  const cover = covers[kit.id];
  const match = cover?.identity;
  if (match && (match.brand !== kit.brand || match.name !== kit.name || match.productNo !== (kit.productNo ?? ""))) return;
  return cover;
}
