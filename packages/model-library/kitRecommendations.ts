import type { Kit } from "@lemo/api-client/domain";
import type { Facet, Interests, Taste, RankingTools } from "./kitDiscovery";

type Visit = { id: string; at: number; keys: string[]; level?: 2 | 3 };
type Item = Facet & { line?: string; machineCode?: string };
type Context = Taste & {
  now: number;
  visits?: Visit[];
  favorites?: ReadonlySet<string>;
  exposure?: ReadonlyMap<string, number>;
  trends?: ReadonlySet<string>;
};

type RecommendationTools = RankingTools & {
  kitLines: (kit: Kit) => string[];
  today: (now: number) => string;
};

export function createKitRecommendations({
  kitFeatures, randomScore, kitLines, releaseDays, today,
}: RecommendationTools) {
  // 同一份公开档案只做一次系列识别。索引更新时新档案对象自动失效。
  const lines = new WeakMap<Kit, string | undefined>();
  function primaryLine(kit: Kit) {
    if (!lines.has(kit)) lines.set(kit, kitLines(kit).find(line => line !== "其他系列"));
    return lines.get(kit);
  }

  function add(map: Interests, key: string, value: number) {
    map.set(key, (map.get(key) ?? 0) + value);
  }

  // 浏览的即时兴趣一天减半，近期兴趣十四天减半。长期由明确操作和深度浏览给出。
  function kitInterests(taste: Context) {
    const recent: Interests = new Map(taste.interests);
    const lasting: Interests = new Map();
    for (const visit of taste.visits ?? []) {
      const days = Math.max(0, taste.now - visit.at) / 86400000;
      const level = visit.level === 3 || visit.level === 2 ? visit.level : 1;
      const favorite = visit.id.startsWith("post:") && taste.favorites?.has(visit.id.slice(5));
      for (const key of visit.keys) {
        add(recent, key, level * (0.5 ** days + 0.5 ** (days / 14)));
        if (favorite && key.startsWith("kit:")) add(lasting, key, 4);
        if (level > 1) add(lasting, key, (level - 1) * 0.5 ** (days / 60));
      }
    }
    return { recent, lasting };
  }

  // 细分特征比笼统的“拼装”更能区分兴趣。连续浏览多个同款式的增益逐渐收敛。
  function match(keys: string[], map: Interests) {
    let score = 0;
    for (const key of keys) {
      const value = map.get(key);
      if (!value) continue;
      const weight = key.startsWith("kit:") ? 1 : key.startsWith("line:") ? .8 :
        key.startsWith("brand:") ? .6 : key.startsWith("type:") ? .08 : .24;
      score += weight * value / (value + 3);
    }
    return score;
  }

  const channels = ["lasting", "recent", "looks", "fresh", "explore"] as const;
  type Channel = typeof channels[number];
  type Candidate = {
    kit: Item; line?: string; noise: number;
    scores: Record<Channel, number>;
  };

  // 各路只排序一次。游标跳过已选项，局部打散只比较队首附近的候选。
  function queue(items: Candidate[], channel: Channel) {
    const ranked = items.filter(item => item.scores[channel] > 0)
      .map(item => ({ item, score: item.scores[channel] + item.noise }))
      .sort((a, b) => b.score - a.score || a.item.kit.id.localeCompare(b.item.kit.id));
    let start = 0;
    return (used: Set<Candidate>, previous?: Candidate) => {
      while (start < ranked.length && used.has(ranked[start].item)) start++;
      let best: Candidate | undefined;
      let high = -Infinity;
      for (let i = start; i < Math.min(ranked.length, start + 16); i++) {
        const { item, score } = ranked[i];
        if (used.has(item)) continue;
        const sameBrand = item.kit.brand && previous?.kit.brand === item.kit.brand;
        const sameLine = sameBrand && item.line && item.line === previous?.line;
        const version = item.kit.machineCode && item.kit.machineCode === previous?.kit.machineCode;
        const value = score - (sameBrand ? .25 : 0) - (sameLine ? .55 : 0) - (version ? 1 : 0);
        if (value > high) { high = value; best = item; }
      }
      return best;
    };
  }

  function mix(items: Candidate[], result: Item[]) {
    if (!items.length) return;
    const used = new Set<Candidate>();
    const signal = items.reduce((max, { scores }) =>
      Math.max(max, scores.lasting, scores.recent, scores.looks), 0);
    const confidence = Math.min(1, signal / .5);
    // 平滑加权轮询，空路立即退出。新用户优先新品、趋势和分散探索。
    const weights = [40 * confidence, 20 * confidence, 15 * confidence, 40 - 25 * confidence, 60 - 50 * confidence];
    const routes = channels.map((channel, i) => ({
      channel, weight: weights[i], credit: 0, next: queue(items, channel),
    })).filter(route => route.weight > 0);
    // 若前四款同厂，优先找其他厂商，包括排在当前队列窗口之外的候选。
    const brands = new Map<string, Candidate[]>();
    for (const item of items) {
      const brand = item.kit.brand;
      if (!brand) continue;
      if (!brands.has(brand)) brands.set(brand, []);
      brands.get(brand)!.push(item);
    }
    for (const group of brands.values()) group.sort((a, b) => a.noise - b.noise);
    let previous: Candidate | undefined;
    let run = 0;
    while (used.size < items.length) {
      let total = 0;
      for (const route of routes) {
        route.credit += route.weight;
        total += route.weight;
      }
      let next: Candidate | undefined;
      for (const route of routes.sort((a, b) => b.credit - a.credit)) {
        next = route.next(used, previous);
        if (!next) {
          total -= route.weight;
          route.weight = 0;
          route.credit = -Infinity;
          continue;
        }
        route.credit -= total;
        break;
      }
      if (!next) break;
      if (run >= 4 && next.kit.brand && next.kit.brand === previous?.kit.brand) {
        let other: Candidate | undefined;
        for (const [brand, group] of brands) {
          if (brand === next.kit.brand) continue;
          while (group.length && used.has(group[group.length - 1])) group.pop();
          if (!group.length) brands.delete(brand);
          else if (!other || group[group.length - 1].noise > other.noise) other = group[group.length - 1];
        }
        if (other) next = other;
      }
      run = next.kit.brand === previous?.kit.brand ? run + 1 : 1;
      used.add(next);
      result.push(next.kit);
      previous = next;
    }
  }

  // 只在模型库默认入口和开发预览使用。分页前生成完整顺序，不把个人记录发给服务端。
  function recommendKits(rows: readonly Item[], taste: Context): Item[] {
    const { recent, lasting } = kitInterests(taste);
    const strength = (taste.interestWeight ?? 100) / 100;
    const wished = new Set(taste.watch.wishes.map(w => w.id));
    for (const brand of taste.watch.brands) add(lasting, "brand:" + brand.name, 6);
    const unique = new Map(rows.map(kit => [kit.id, kit]));
    const entries = Array.from(unique.values(), kit => {
      const line = kit.line ?? ("name" in kit ? primaryLine(kit as Kit) : undefined);
      const keys = kitFeatures(kit);
      if (line) keys.push("line:" + kit.brand + ":" + line);
      const owned = taste.owned.has(kit.id);
      const weight = owned ? 8 : wished.has(kit.id) ? 6 : lasting.get("kit:" + kit.id) ?? 0;
      if (weight) for (const key of keys) {
        if (!key.startsWith("kit:")) add(lasting, key, weight);
      }
      return { kit, keys, line, owned };
    });
    const day = today(taste.now);
    const groups: Candidate[][] = [[], [], [], []];
    for (const { kit, keys, line, owned } of entries) {
      // 极弱的旧信号不应仅因大于零就占据一整路名额。
      const effective = (score: number) => score * strength >= .05 ? score * strength : 0;
      const long = effective(match(keys, lasting) + (wished.has(kit.id) ? .75 : 0));
      const short = effective(match(keys, recent));
      const looks = owned ? 0 : effective(taste.looks?.get(kit.id) ?? 0);
      const days = releaseDays(kit.releaseDate, day);
      const fresh = (taste.trends?.has(kit.id) ? .8 : 0) +
        (days !== null && days >= -30 && days <= 7 ? 1 - Math.abs(days) / 40 : 0);
      const noise = randomScore(taste.seed, kit.id) - (taste.exposure?.get(kit.id) ?? 0);
      const group = (taste.previous?.has(kit.id) ? 2 : 0) + Number(owned);
      groups[group].push({ kit, line, noise, scores: {
        lasting: long, recent: short, looks, fresh,
        explore: 1 / (1 + long + short + looks),
      } });
    }
    const result: Item[] = [];
    for (const group of groups) mix(group, result);
    return result;
  }

  return {
    primaryLine, kitInterests, recommendKits,
  };
}
