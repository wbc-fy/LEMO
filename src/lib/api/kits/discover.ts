import { businessApi } from "@/lib/edition/business";
import { kitsByIds } from "./search";

type Answer = { mode: "image" | "grid" | "text"; hits: { id: string; reasons: string[] }[] };

export async function discover(source: string | Blob, signal: AbortSignal) {
  const text = typeof source === "string";
  const response = await fetch(businessApi("/api/search/discover"), {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error", signal,
    headers: { "Content-Type": text ? "application/json" : "image/jpeg" },
    body: text ? JSON.stringify({ text: source }) : source,
  });
  if (!response.ok) throw Error(response.status === 429 ? "搜索较频繁，请稍后重试" :
    !text && response.status === 503 ? "图片索引暂不可用，请尝试按描述找模型" : "暂时无法搜索，请重试");
  const { hits, mode }: Answer = await response.json();
  const kits = await kitsByIds(hits.map(h => h.id), { titles: "page" });
  const rows = new Map(kits.map(kit => [kit.id, kit]));
  const items = hits.flatMap(h => {
    const kit = rows.get(h.id);
    return kit ? [{ kit, reasons: h.reasons }] : [];
  });
  return { items, mode };
}
