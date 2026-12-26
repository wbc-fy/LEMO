import { KIT_FIRST_PAGE_KEY, savesSearches, searchGeneration } from "./searchPrivacy";
import { KIT_PAGE_SIZE } from "./kitMatching";

// first 只管相邻首批换款。只有真正进入视口的型号才写入多轮曝光。
type Round = { seed: number; seen: string[] };
export type Exposure = { first: string[]; rounds: Round[] };
const maxSeen = 3 * KIT_PAGE_SIZE;
const ids = (value: unknown, limit: number): string[] => Array.isArray(value)
  ? value.slice(0, limit).filter(id => typeof id === "string" && id.length > 0 && id.length <= 100) : [];

export function readExposure(owner: string): Exposure {
  if (owner && savesSearches()) {
    try {
      const data = JSON.parse(sessionStorage.getItem(KIT_FIRST_PAGE_KEY + owner) || "null");
      // 上一版仅存首批数组，不能由此推断用户看过哪些卡片。
      if (Array.isArray(data)) return { first: ids(data, KIT_PAGE_SIZE), rounds: [] };
      if (Array.isArray(data?.rounds)) return {
        first: ids(data.first, KIT_PAGE_SIZE),
        rounds: data.rounds.slice(0, 4).filter((r: Round) => Number.isSafeInteger(r?.seed))
          .map((r: Round) => ({ seed: r.seed, seen: ids(r.seen, maxSeen) })),
      };
    } catch { /* 禁用存储时按本次种子推荐 */ }
  }
  return { first: [], rounds: [] };
}

function save(owner: string, data: Exposure) {
  try { sessionStorage.setItem(KIT_FIRST_PAGE_KEY + owner, JSON.stringify(data)); }
  catch { /* 本机空间不足不影响浏览 */ }
}

export function startRound(owner: string, seed: number, first: string[], generation: number) {
  if (!owner || !savesSearches() || generation !== searchGeneration) return;
  const { rounds } = readExposure(owner);
  if (rounds[0]?.seed === seed) return;
  save(owner, { first: first.slice(0, KIT_PAGE_SIZE), rounds: [{ seed, seen: [] }, ...rounds.slice(0, 3)] });
}

export function recordExposure(owner: string, seed: number, visible: string[], generation: number) {
  if (!owner || !savesSearches() || generation !== searchGeneration) return;
  const data = readExposure(owner);
  const round = data.rounds[0];
  if (!round || round.seed !== seed) return;
  const additions = visible.filter(id => !round.seen.includes(id));
  if (!additions.length) return;
  round.seen = [...new Set([...round.seen, ...additions])].slice(-maxSeen);
  save(owner, data);
}

export function exposurePenalty({ rounds }: Exposure) {
  const penalties = new Map<string, number>();
  rounds.forEach(({ seen }, i) => {
    for (const id of new Set(seen)) {
      penalties.set(id, Math.min(1.5, (penalties.get(id) ?? 0) + 0.9 * 0.5 ** i));
    }
  });
  return penalties;
}
