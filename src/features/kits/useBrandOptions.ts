"use client";

import { useEffect, useMemo, useState } from "react";
import { libraryCandidates } from "@/lib/api/kits/search";
import { modelBrands } from "@/lib/modelBrands.mjs";
import type { Kit } from "@/lib/types";

// 空条件复用图鉴的公开索引。授权厂商只从当前会话的可见行派生。
export function brandOptions(brands: string[], site: Kit[]) {
  return [...new Set([...modelBrands, ...brands, ...site.flatMap(row => row.brand ? [row.brand] : [])])];
}

export function useBrandOptions(enabled: boolean, site: Kit[]) {
  const [brands, setBrands] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    libraryCandidates({keyword:"",brand:"",grade:"",scale:"",trend:false}).then(({facets}) => {
      if (live) setBrands([...new Set(facets.flatMap(row => row.brand ? [row.brand] : []))]);
    }).catch(() => { if (live) setBrands([]); });
    return () => { live = false; };
  }, [enabled]);
  return useMemo(() => brandOptions(brands, site), [brands, site]);
}
