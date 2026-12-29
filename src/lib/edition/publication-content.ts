"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { openPublicationReader } from "./publication-client";
import { observePublications, publicationVersion } from "./session";

type Page = { page: number; perPage: number };
type Request =
  | ({ kind: "favorites" } & Page)
  | ({ kind: "search"; keyword: string } & Page)
  | ({ kind: "kit"; kitIds: string[]; tutorial: boolean | null } & Page)
  | { kind: "detail"; id: string; slot?: number };

async function load(request: Request) {
  const reader = openPublicationReader();
  if (!reader) throw Error("图文暂不可用");
  if (request.kind === "favorites")
    return { kind: "favorites" as const, ...await reader.favorites(request.page, request.perPage) };
  if (request.kind === "search") {
    const { posts, ...page } = await reader.searchPostsPaged(request);
    return { kind: "search" as const, items: posts, ...page };
  }
  if (request.kind === "kit") {
    const { kitIds, tutorial, page, perPage } = request;
    return { kind: "kit" as const, page, ...await reader.kitPosts(kitIds, tutorial, page, perPage) };
  }
  const { item, images, coverIndex, photo, canReport } = await reader.detail(request.id);
  const slot = request.slot ?? coverIndex;
  const src = slot === null ? null : await photo(slot);
  return { kind: "detail" as const, item, images, coverIndex, slot, src, canReport: canReport === true };
}

type Result = { phase: "ready"; data: Awaited<ReturnType<typeof load>> } | { phase: "unavailable" };
const serverVersion = () => 0;

// 只保存当前请求的一页或一张图。切换会话或查询时，首次渲染就隐藏旧结果。
export function usePublicationContent(request: Request | null): Result | { phase: "idle" | "loading" } {
  const version = useSyncExternalStore(observePublications, publicationVersion, serverVersion);
  const key = JSON.stringify(request);
  const [result, setResult] = useState<{ key: string; version: number; value: Result }>();
  useEffect(() => {
    setResult(undefined);
    if (key === "null") return;
    let active = true;
    function finish(value: Result) {
      if (active && version === publicationVersion()) setResult({ key, version, value });
    }
    void load(JSON.parse(key)).then(data => finish({ phase: "ready", data }), () => finish({ phase: "unavailable" }));
    return () => { active = false; };
  }, [key, version]);
  if (!request) return { phase: "idle" };
  return result?.version === version && result.key === key ? result.value : { phase: "loading" };
}
