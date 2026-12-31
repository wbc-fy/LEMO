import "server-only";
import { community, type Post } from "../../../services/ai/knowledge/player-terms";
export { consensus, experience, playerTerms } from "../../../services/ai/knowledge/player-terms";

import { pairedSite } from "../config";
import { readTagKey } from "../siteTags";

export function feedbackPosts() {
  return pairedSite
    ? 'status="published" && isAd=false && (kitId!="" || tags~"乐模 型号/kit:")'
    : 'status="published" && isAd=false && kitId!=""';
}

// 一条体验只允许归属到一个型号，歧义或混用两类编号时不计入。
export function feedbackKit(row: {kitId?:string;tags?:unknown}) {
  const keys = new Set<string>();
  if (row.kitId && /^[a-z0-9]{15}$/.test(row.kitId)) keys.add(row.kitId);
  if (pairedSite && Array.isArray(row.tags)) for (const key of row.tags) {
    const tag = typeof key === "string" && readTagKey(key);
    if (tag && tag.kind === "kit" && tag.value.startsWith("kit:")) keys.add(tag.value);
  }
  return keys.size === 1 ? [...keys][0] : "";
}

let current:
  | {
      base: string;
      until: number;
      value: Promise<ReturnType<typeof community>>;
    }
  | undefined;
export function communityTerms() {
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) return community([]);
  if (current?.base === base && current.until > Date.now())
    return current.value;
  const params = new URLSearchParams({
    fields: "kitId,authorId,status,isAd,title,excerpt" + (pairedSite ? ",tags" : ""),
    filter: feedbackPosts(),
    sort: "-created,id",
    perPage: "1000",
    skipTotal: "1",
  });
  const value = (async () => {
    const signal = AbortSignal.timeout(3500);
    const posts: Post[] = [];
    for (let page = 1; page <= 100; page++) {
      params.set("page", String(page));
      const r = await fetch(base + "/api/collections/posts/records?" + params, {
        cache: "no-store",
        redirect: "error",
        signal,
      });
      if (!r.ok) throw Error("玩家帖子不可用");
      const { items } = await r.json();
      posts.push(...(pairedSite ? items.map((row:Post) => ({...row,kitId:feedbackKit(row)})) : items));
      if (items.length < 1000) return community(posts);
    }
    return community([]);
  })().catch(() => community([]));
  current = { base, until: Date.now() + 300000, value };
  return value;
}
