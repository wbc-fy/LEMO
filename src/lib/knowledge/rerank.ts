import "server-only";
import type { Kit } from "./public-index";

// 不发图片、向量、URL 或历史对话。外观标签与评价均来自已绑定的公开档案。
export function rankDocument(k: Kit) {
  return [
    k.zh || k.name,
    k.scale,
    k.grade,
    k.visual,
    k.palette,
    k.size,
    k.feedback,
    k.specs,
  ]
    .filter(Boolean)
    .join("，")
    .slice(0, 200);
}

type Hit = { kit: Kit; coverage: number };

// 保留原始首位，语义首位只有直接证据不减时才进入第二位。前五之外用倒数名次融合。
export function fuse<T extends Hit>(hits: T[], scores: number[]) {
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const head = new Set([0]);
  const lead = order[0];
  if (hits[lead].coverage >= Math.max(1, hits[0].coverage)) head.add(lead);
  for (let i = 0; i < hits.length && head.size < 5; i++) head.add(i);
  const weight = (i: number) => 1 / (6 + i) + 1 / (6 + order.indexOf(i));
  const tail = hits
    .map((_, i) => i)
    .filter((i) => !head.has(i))
    .sort((a, b) => weight(b) - weight(a));
  return [...head, ...tail].map((i) => hits[i]);
}

export async function rerank<T extends Hit>(
  hits: T[],
  query: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const port = Number(process.env.LEMO_RERANK_PORT);
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !query.trim() ||
    hits.length < 2 ||
    hits.length > 24
  )
    return hits;
  try {
    const response = await fetch("http://127.0.0.1:" + port + "/rank", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query.slice(0, 320),
        docs: hits.map((h) => rankDocument(h.kit)),
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
    });
    if (!response.ok) return hits;
    const data = await response.json();
    signal.throwIfAborted();
    if (
      data?.model !== "bge-v2-m3-int8" ||
      !Array.isArray(data.scores) ||
      data.scores.length !== hits.length ||
      !data.scores.every(Number.isFinite)
    )
      return hits;
    return fuse(hits, data.scores);
  } catch {
    signal.throwIfAborted();
    return hits;
  }
}
