"use client";

import { useEffect, useState } from "react";
import { kitUrl } from "@/lib/kitMarket";

const channelKey = "lemo.explore.channel";
let partsHref = "/mod-parts";

export function rememberExplore(kits: boolean, kitId: string) {
  if (!kits) partsHref = kitUrl(kitId);
  try { sessionStorage.setItem(channelKey, kits ? "kits" : "parts"); }
  catch { /* 隐私模式下仍可通过地址直接进入频道 */ }
}

// 显式链接优先，只有主导航回访才读取上次选择。
export function useExploreHref(pathname: string) {
  const [href, setHref] = useState("/mod-parts");
  useEffect(() => {
    let kits = pathname.startsWith("/kits");
    if (!kits && !pathname.startsWith("/mod-parts")) {
      try { kits = sessionStorage.getItem(channelKey) === "kits"; } catch { /* 使用默认频道 */ }
    }
    setHref(kits ? "/kits" : partsHref);
  }, [pathname]);
  return href;
}

export function lastPartsHref() {
  return partsHref;
}
