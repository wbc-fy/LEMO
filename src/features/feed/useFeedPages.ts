"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mergeById } from "@lemo/api-client/records";
import type { PostsPage } from "@/lib/api/posts/queries";
import type { Post } from "@/lib/types";

type Page = PostsPage & { batches?: Post[][]; filterLocal?: (posts: Post[]) => Post[] };

export function useFeedKeyword(keyword:string) {
  const [term,setTerm] = useState(keyword);
  useEffect(() => {
    const timer = setTimeout(()=>setTerm(keyword),300);
    return ()=>clearTimeout(timer);
  },[keyword]);
  return term;
}

// 首屏、续页和下拉刷新共享同一序号。只让当前查询更新数据、报错和加载状态。
export function useFeedPages<Q extends object>(
  query: Q, load: (q: Q & {page:number})=>Promise<Page>, initial?: Page, keepBatches=false,
) {
  const [data,setData] = useState<Page | null>(initial ?? null);
  const [error,setError] = useState("");
  const [pending,setPending] = useState<"more" | "refresh" | null>(null);
  const generation = useRef(0);
  const seeded = useRef(!!initial);
  const reload = useCallback(async () => {
    const request = ++generation.current;
    setPending(null);
    setError("");
    setData(null);
    try {
      const first = await load({...query,page:1});
      if (generation.current === request) setData(first);
    } catch (err) {
      if (generation.current === request) setError(message(err));
    }
  },[query,load]);
  useEffect(()=>{
    if (seeded.current) seeded.current=false;
    else void reload();
    return ()=>{ generation.current++; };
  },[reload]);

  const hasMore = !!data?.paged && data.page < data.totalPages;
  const loadMore = useCallback(async () => {
    if (!data || !hasMore || pending) return;
    const request = ++generation.current;
    setPending("more");
    setError("");
    try {
      const next = await load({...query,page:data.page+1});
      if (generation.current !== request) return;
      setData({...next, items:mergeById(data.items,next.items),
        ...(keepBatches ? {batches:[...(data.batches ?? [data.items]),next.items]} : {})});
    } catch (err) {
      if (generation.current === request) setError(message(err));
    } finally {
      if (generation.current === request) setPending(null);
    }
  },[data,hasMore,pending,load,query,keepBatches]);

  const refreshPage = useCallback(async (allowOffline:boolean) => {
    if (!data || pending) return;
    const request = ++generation.current;
    setPending("refresh");
    try {
      const first = await load({...query,page:1});
      if (generation.current !== request) return;
      if (!first.remote && !allowOffline) return false;
      setData(first);
      setError("");
      return true;
    } catch {
      if (generation.current === request) return false;
    } finally {
      if (generation.current === request) setPending(null);
    }
  },[data,pending,load,query]);
  return { data,error,hasMore,loadingMore:pending==="more",refreshing:pending==="refresh",reload,loadMore,refreshPage };
}

function message(error:unknown) {
  return (error instanceof Error && error.message) || "网络错误，请重试";
}
