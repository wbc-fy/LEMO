import { sharedAccount } from "../core/site-routing";
import { pb } from "@/lib/pocketbase";
import { businessApi } from "@/lib/edition/business";
import { kitsByIds } from "./search";

type Answer = { partial?: boolean; mode: "image" | "grid" | "text"; hits: { id: string; reasons: string[] }[] };

export async function discover(source: string | Blob, signal: AbortSignal) {
  const text = typeof source === "string";
  // 查询图片和描述只进入当前站。共享目录在服务端匿名读取，既不带账号也不带查询。
  const url = businessApi("/api/search/discover");
  if (url !== "/api/search/discover") throw Error("搜索服务配置异常");
  const token = sharedAccount ? pb().authStore.token : "";
  const check = () => {
    signal.throwIfAborted();
    if (sharedAccount && token !== pb().authStore.token) throw Error("账号已变化，请重新搜索");
  };
  const response = await fetch(url, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error", signal,
    headers: { ...(token ? {Authorization:"Bearer " + token} : {}), "Content-Type": text ? "application/json" : "image/jpeg" },
    body: text ? JSON.stringify({ text: source }) : source,
  });
  if (!response.ok) throw Error(response.status === 429 ? "搜索较频繁，请稍后重试" :
    !text && response.status === 503 ? "图片索引暂不可用，请尝试按描述找模型" : "暂时无法搜索，请重试");
  const { hits, mode, partial }: Answer = await response.json();
  check();
  let incomplete = !!partial;
  const kits = await kitsByIds(hits.map(h => h.id), { titles: "page", onPartial: () => { incomplete = true; } });
  check();
  const rows = new Map(kits.map(kit => [kit.id, kit]));
  const items = hits.flatMap(h => {
    const kit = rows.get(h.id);
    return kit ? [{ kit, reasons: h.reasons }] : [];
  });
  return { items, mode, partial: incomplete || items.length !== hits.length };
}
