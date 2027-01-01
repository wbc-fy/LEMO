"use client";

import { useCallback, useState } from "react";
import Button from "@/components/ui/Button";
import { useCatalogState } from "./useSiteCatalog";
import { createSiteCatalogReader } from "@/lib/api/cabinet/modTags";
import { listSiteDayQuotes } from "@/lib/api/kits/prices";
import { currentHour } from "@/lib/kitPrices";
import type { ModelFilter } from "@/lib/searchIntent";

export function CatalogStatus({state}: {state: Pick<ReturnType<typeof useCatalogState>, "status" | "loading" | "failed" | "retry">}) {
  if (state.loading) return <p className="lm-meta" role="status">正在读取本站型号…</p>;
  if (state.status === "denied") return <p role="status">当前账号暂时无法查看本站型号</p>;
  if (state.failed) return <div role="alert">本站型号暂时无法加载 <Button variant="soft" onClick={state.retry}>重试</Button></div>;
  return null;
}

export function useSiteSearch(keyword:string, literal:boolean, filter?:ModelFilter) {
  const [read] = useState(createSiteCatalogReader);
  const load = useCallback(async () => {
    const [rows, { searchSite }] = await Promise.all([read(), import("./siteListing")]);
    const now = currentHour();
    const quotes = rows.length && filter?.budget ? await listSiteDayQuotes(now) : [];
    return searchSite(rows,keyword,literal,now,filter,quotes);
  }, [filter,keyword,literal,read]);
  return useCatalogState(keyword ? load : null);
}
