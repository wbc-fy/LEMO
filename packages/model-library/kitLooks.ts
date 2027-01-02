export type LookMatch = { id: string; key: string; strength: number };
export type LookMemory = { source: string; bank: string; matches: LookMatch[] };
export type LookCard = LookMatch & {
  name: string;
  brand: string;
  image?: string;
  credit?: string;
  verified: string[];
  visual: boolean;
};
export type LookResponse = {
  id: string;
  source: string;
  bank: string;
  items: LookCard[];
};

// 浏览器仅保留相似款编号和失效键。关联两端的版本都必须仍在当前目录中。
export function lookBoosts(
  rows: readonly { id: string; lookKey?: string }[],
  visits: readonly { id: string; at: number; look?: LookMemory }[],
  bank: string | undefined,
  now: number,
) {
  const scores = new Map<string, number>();
  if (!bank || !visits.length) return scores;
  const keys = new Map(rows.map((row) => [row.id, row.lookKey]));
  for (const v of visits) {
    const data = v.look;
    if (
      !v.id.startsWith("kit:") ||
      !data ||
      data.bank !== bank ||
      !data.source ||
      data.source !== keys.get(v.id.slice(4)) ||
      !Array.isArray(data.matches)
    )
      continue;
    const decay = 0.5 ** (Math.max(0, now - v.at) / (14 * 86400000));
    for (const hit of data.matches.slice(0, 12)) {
      if (
        !hit?.key ||
        keys.get(hit.id) !== hit.key ||
        !Number.isFinite(hit.strength) ||
        hit.strength <= 0 ||
        hit.strength > 1 ||
        v.id === "kit:" + hit.id
      )
        continue;
      // 多个不同来源互相印证，限定总增益，避免重复刷同一类产品。
      const old = scores.get(hit.id) || 0;
      scores.set(hit.id, old + (1 - old) * 0.78 * decay * hit.strength);
    }
  }
  return scores;
}
