import { commentReviews } from "./comment-reviews";
import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { hash, type Kit } from "./public-index";
import { reviewPlatform, observations, isCommentHref, isSiteKitHref } from "./review-links";
import type { CitationSource } from "./citation-types";

const schema = z.object({
  proofs: z
    .array(z.string().regex(/^[a-f0-9]{64}$/))
    .max(5)
    .optional(),
  edition: z
    .string()
    .regex(/^[a-z0-9]{15}$/)
    .optional(),
  title: z.string().max(140),
  url: z.string().max(180).refine(reviewPlatform),
  labels: z.array(z.string().refine((v) => observations.includes(v))).max(5),
  alias: z
    .string()
    .regex(/^[\p{Script=Han}A-Za-z0-9]{2,8}$/u)
    .optional(),
  time: z.number().int(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
type Review = z.infer<typeof schema>;
let cache: { key: string; items: Review[] } | undefined;
export async function reviews() {
  const path = join(
    process.env.LEMO_KIT_FACTS_DIR ||
      process.env.LEMO_SYNC_DIR ||
      ".model-sync",
    "reviews.json",
  );
  try {
    const info = await stat(path);
    if (info.size > 8000000) return [];
    const key = path + ":" + info.mtimeMs + ":" + info.size;
    if (cache?.key !== key) {
      const data = JSON.parse(await readFile(path, "utf8"));
      const items: Review[] = [];
      for (const item of data.rows.slice(0, 4000)) {
        const result = schema.safeParse(item);
        if (
          result.success &&
          (reviewPlatform(result.data.url) !== "Pocchi" ||
            (result.data.edition &&
              result.data.proofs?.length === result.data.labels.length))
        )
          items.push(result.data);
      }
      cache = { key, items };
    }
    const now = Date.now();
    return cache.items.filter(
      (x) => x.time <= now && now - x.time < 7 * 86400000,
    );
  } catch {
    return [];
  }
}

function norm(name: string) {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/rg\s*gp01宇宙型/g, "rggp01fb")
    .replace(/全装备独角兽/g, "全装甲独角兽")
    .replace(/shining gundam/g, "闪光高达")
    .replace(
      /1\/(?:60|100|144|48|12|72)\b|#\d+|ver\.?|高达|敢达|gundam|ガンダム|[\s·\-_/【】]/g,
      "",
    );
}
function summary(row: Review) {
  const platform =
    row.edition && isCommentHref(row.url, row.edition)
      ? "站内评论"
      : reviewPlatform(row.url);
  return (
    (row.labels.includes("开箱或评测线索")
      ? "评测线索·"
      : row.labels.includes("J4断桩修复教程")
        ? "教程线索·"
        : "玩家观察·") +
    platform +
    (platform === "贴吧"
      ? "公开摘要"
      : platform === "B站"
        ? "视频标题或简介"
        : "公开摘要") +
    "（" +
    row.labels.join("、") +
    "）"
  );
}
function tag(row: Review, id: string) {
  return (
    "〔评" +
    hash(id + row.url + row.fingerprint + summary(row)).slice(0, 12) +
    "〕"
  );
}

// 每次以当前可见型号重新匹配。完整等级、机体、版本一并匹配，不能仅凭昵称和系列认款。
export function bindReviews(kits: Map<string, Kit>, items: Review[]) {
  const codes = new Map<string, Set<string>>();
  const byKey = new Map<string, Set<string>>();
  const result = new Map<string, { feedback: string; aliases: string[] }>();
  if (!items.length) return result;
  for (const k of kits.values()) {
    const code = (k.productNo || "").normalize("NFKC").toUpperCase();
    if (/^[A-Z][A-Z0-9-]{5,23}$/.test(code) && /\d/.test(code)) {
      const ids = codes.get(code) ?? new Set<string>();
      ids.add(k.id);
      codes.set(code, ids);
    }
    for (const name of [k.name, k.zh]) {
      if (!name) continue;
      let key = norm(name);
      const grade = norm(k.grade || "");
      if (
        /^(mgex|mgsd|rg|hg|mg|pg|hguc)$/.test(grade) &&
        !key.startsWith(grade)
      )
        key = grade + key;
      if (key.length < 4 || /^(?:rg|mg|hg|pg)$/.test(key)) continue;
      // 允许玩家省略 GP 系列的 RX-78 前缀，但保留等级、机号、Fb 等版本后缀。
      const short = key.replace(
        /^(mg|rg|hguc|hg)rx78(gp0[1-4](?:fb)?)$/,
        "$1$2",
      );
      // 只接受包含级别及完整角色名的标准款简称，保留彩透版等版本后缀。
      const series =
        k.brand === "摩动核"
          ? key.replace(
              /^bvxh\d+(迅勇级)\p{Script=Han}{2}宫\p{Script=Han}{2}星君(\p{Script=Han}{2,4})$/u,
              "$1$2",
            )
          : key;
      // 只接受厂牌、拼装线、明确版别和完整角色同时出现；不从省略版别的简称反推普通版。
      const variant =
        k.brand === "摩动核" && k.productType === "拼装" && name === k.name
          ? name
              .normalize("NFKC")
              .match(
                /^MNP-XH\d+[A-Z]+\s+\S+星\s+\S+\s+(\p{Script=Han}{2,4})\s*\((精制版|彩透版)\)$/u,
              )
          : null;
      const versioned = variant
        ? ["拼装" + variant[2] + variant[1], "拼装" + variant[1] + variant[2]]
        : [];
      for (const exact of new Set([key, short, series, ...versioned])) {
        const ids = byKey.get(exact) ?? new Set<string>();
        ids.add(k.id);
        byKey.set(exact, ids);
      }
    }
  }
  const prefixes = new Set([...byKey.keys()].map((name) => name.slice(0, 4)));
  const matches = new Map<string, Review[]>(),
    seen = new Set<string>();
  const votes = new Map<string, Map<string, Set<string>>>();
  for (const row of items) {
    if (seen.has(row.url) || seen.has(row.fingerprint)) continue;
    if (row.edition && isCommentHref(row.url, row.edition)) {
      const kit = kits.get(row.edition);
      if (
        !kit ||
        kit.pendingVerification ||
        !row.labels.every((t) => observations.includes(t))
      )
        continue;
      if (
        kit.productType === "成品" &&
        row.labels.some((t) => /组合|拼装|修桩|桩位|水口|素组/.test(t))
      )
        continue;
      seen.add(row.url);
      seen.add(row.fingerprint);
      matches.set(kit.id, [...(matches.get(kit.id) || []), row]);
      continue;
    }
    if (reviewPlatform(row.url) === "Pocchi") {
      const kit = row.edition && kits.get(row.edition);
      if (
        !kit ||
        kit.name !== row.title ||
        kit.brand !== "万代" ||
        kit.pendingVerification ||
        [...kits.values()].some(
          (other) =>
            other.id !== kit.id &&
            other.brand === kit.brand &&
            norm(other.name) === norm(kit.name),
        )
      )
        continue;
      seen.add(row.url);
      seen.add(row.fingerprint);
      if (row.labels.length)
        matches.set(kit.id, [...(matches.get(kit.id) || []), row]);
      continue;
    }
    const text = norm(row.title);
    if ((text.match(/mgex|mgsd|hguc|mg|rg|pg|hg/g) || []).length > 1) continue;
    const ids = new Set<string>();
    for (let start = 0; start <= text.length - 4; start++) {
      if (!prefixes.has(text.slice(start, start + 4))) continue;
      if (start && /[a-z0-9]/.test(text[start - 1])) continue;
      for (
        let end = start + 4;
        end <= Math.min(text.length, start + 100);
        end++
      ) {
        const found = byKey.get(text.slice(start, end));
        if (
          !found ||
          /^(?:[a-z0-9.]|限定|透明|电镀|豪华|全弹|特别版|改色|重涂|异色|特装|初音|未启动)/.test(
            text.slice(end),
          )
        )
          continue;
        found.forEach((id) => ids.add(id));
      }
    }
    // 国产厂商常用完整货号发帖。保留所有尾码，必须同时出现厂牌且全库唯一。
    const tokens =
      row.title
        .normalize("NFKC")
        .toUpperCase()
        .match(/[A-Z0-9-]+/g) || [];
    for (const token of tokens) {
      const exact = codes.get(token);
      if (!exact) continue;
      if (exact.size !== 1) {
        ids.clear();
        break;
      }
      const [id] = exact;
      const kit = kits.get(id)!;
      if (
        kit.brand &&
        text.includes(norm(kit.brand)) &&
        !kit.pendingVerification
      )
        ids.add(id);
    }
    if (ids.size !== 1) continue;
    const [id] = ids,
      k = kits.get(id)!;
    const scale = row.title.match(/1\/\d{1,4}\b/)?.[0];
    if (scale && k.scale !== scale) continue;
    if (k.brand === "摩动核" && !text.includes("摩动核")) continue;
    if (k.brand === "摩动核") {
      const editions =
        text.match(/精制版|彩透版|威武色版|普通版|标准版/g) ?? [];
      if (
        editions.some((v) => !norm(k.name).includes(v)) ||
        (/成品/.test(text) && k.productType === "拼装") ||
        (/拼装/.test(text) && k.productType === "成品")
      )
        continue;
    }
    if (
      /高高|星动|万模汇|唯美|大班|长龙|长龍|方大竞|再版|放大版|魔改|扩展包|q版/.test(
        text,
      )
    )
      continue;
    if (
      /限定|透明|电镀|豪华|全弹|特别版|改色|重涂|异色|特装|初音|未启动|清透|会场版|高达基地|金属色|clearcolor|limited/.test(
        text,
      )
    )
      continue;
    if (/万代|bandai/.test(text) && !/万代|bandai/i.test(k.brand)) continue;
    if (/寿屋|狗屋|kotobukiya/.test(text) && !/寿屋|kotobukiya/i.test(k.brand))
      continue;
    seen.add(row.url);
    seen.add(row.fingerprint);
    if (row.labels.length) matches.set(id, [...(matches.get(id) || []), row]);
    if (row.alias) {
      const map = votes.get(row.alias) ?? new Map();
      const platforms = map.get(id) ?? new Set();
      platforms.add(reviewPlatform(row.url));
      map.set(id, platforms);
      votes.set(row.alias, map);
    }
  }
  for (const [id, rows] of matches) {
    const distinct = new Map<string, Review>();
    for (const row of rows) {
      const key = reviewPlatform(row.url) || "站内评论";
      if (!distinct.has(key)) distinct.set(key, row);
    }
    const chosen = [...new Set([...distinct.values(), ...rows])].slice(0, 4);
    result.set(id, {
      feedback: chosen.map((r) => summary(r) + tag(r, id)).join("；"),
      aliases: [],
    });
  }
  for (const [term, map] of votes) {
    if (map.size !== 1) continue;
    const [[id, platforms]] = map;
    if (platforms.size < 2) continue;
    const r = result.get(id) ?? { feedback: "", aliases: [] };
    r.aliases.push(term);
    result.set(id, r);
  }
  return result;
}

// 链接从当前有效索引重建，历史只保留摘要和指纹。过期或撤回时去掉对应摘要。
export async function linkReviews(sources: CitationSource[]) {
  if (!sources.some((s) => s.excerpt.includes("〔评"))) return sources;
  const items: Review[] = await reviews();
  if (sources.some((s) => s.excerpt.includes("玩家观察·站内评论")))
    items.push(...(await commentReviews(true)));
  return sources.map((s) => {
    if (
      !((s.sourceId.startsWith("kits/") && isSiteKitHref(s.href,s.sourceId.slice(5))) ||
        (/^kits\/[a-z0-9]{15}$/.test(s.sourceId) && s.href === "/" + s.sourceId)) ||
      !s.excerpt.includes("〔评")
    )
      return s;
    const links: string[] = [];
    const excerpt = s.excerpt.replace(
      /(?:教程线索·|玩家观察·|评测线索·)(?:贴吧公开摘要|B站视频标题或简介|知乎公开摘要|小红书公开摘要|微博公开摘要|78动漫公开摘要|Pocchi公开摘要|站内评论公开摘要)（[^〔]{1,128}）〔评[a-f0-9]{12}〕/g,
      (value) => {
        const item = items.find(
          (r) =>
            value.startsWith(summary(r)) &&
            summary(r) + tag(r, s.sourceId.slice(5)) === value,
        );
        if (!item) return "该评价已失效";
        if (item.edition && item.edition !== s.sourceId.slice(5))
          return "该评价已失效";
        links.push(item.url);
        return summary(item);
      },
    );
    return { ...s, excerpt, reviewLinks: links.slice(0, 4) };
  });
}
