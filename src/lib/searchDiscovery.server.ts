import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { type Candidate } from "./kitDiscovery";
import { kitIntent } from "./kitQuery";
import { kitConditions, kitMatcher } from "./kitMatching";
import type { Appearance } from "./kitLooks.server";
import { conceptHints, expandFilter, queryGroups } from "./knowledge/player-semantics";
import { featureWords } from "./knowledge/kit-chinese";
import { similarity, type Vector } from "./knowledge/clip";
import { normalizeSearchTerm } from "./searchTerms";

type Index = { entries: Candidate[]; looks: Map<string, Appearance> };
type Hit = { id: string; reasons: string[]; score: number };

function top(hits: Hit[]) {
  return hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 12).map(({ id, reasons }) => ({ id, reasons }));
}

// 一款多张图仅占一个名额。只使用现有索引已核对版本和公开封面的文件名。
function bestView(row: Appearance, vector: Vector, bank: Map<string, Vector>) {
  let best = -1;
  for (const file of row.files) {
    const other = bank.get(file);
    if (other) best = Math.max(best, similarity(vector, other));
  }
  return best;
}

export function semanticPlan(description: string) {
  const { positive, excluded } = kitIntent(description);
  const concepts = conceptHints(positive);
  const eyes = positive.match(/[红蓝金绿紫](?:眼|瞳)/g) ?? [];
  const groups = queryGroups([...concepts.map(featureWords), ...eyes.map(s => [s, s[0] + "瞳", s[0] + "眼"])])
    .map(({ key, direct, hints }) => ({ key, direct: direct.map(normalizeSearchTerm), hints: hints.map(normalizeSearchTerm) }));
  const kind = /机娘|机甲少女/.test(positive) ? "机娘" : /机甲|机器人/.test(positive) ? "机甲" : "";
  // 去掉已识别的特征和连接词。保留型号、品牌、等级和版本，交给普通检索的严格条件。
  let rest = normalizeSearchTerm(positive);
  const aliases = [...concepts.flatMap(featureWords), ...eyes].sort((a, b) => b.length - a.length);
  for (const word of aliases) if (word.length > 1) rest = rest.replaceAll(normalizeSearchTerm(word), " ");
  rest = rest.replace(/机甲少女|机娘|机甲|机器人|[，、。,]/g, " ")
    .replace(/(?:^|\s)(?:我想要|想找|帮我找|找一款|找个|想要|有没有|带有|有着|一款|带|有|的|和|又|且|配备|搭载|风格|模型|找)+(?=\s|$)/g, " ")
    .trim();
  const keyword = [rest, ...excluded.map(t => "-" + t)].filter(Boolean).join(" ");
  const blocked = excluded.flatMap(t => expandFilter(conceptHints(t))).map(normalizeSearchTerm);
  // 仅有外观词加排除词时不能给普通引擎传一个纯排除查询。
  const matches = rest ? kitMatcher({ keyword, grade: "", scale: "", brand: "" })
    : kitConditions("模型 " + keyword).allowed;
  return { kind, groups, rest, blocked, matches };
}

export async function semanticHits(index: Index, plan: ReturnType<typeof semanticPlan>,
  vector?: Vector, bank?: Map<string, Vector>, signal?: AbortSignal) {
  const hits: Hit[] = [];
  const { groups, kind, matches, blocked, rest } = plan;
  if (!groups.length && !kind && !rest) return [];
  for (const [i, { kit, text }] of index.entries.entries()) {
    if (i % 512 === 0) {
      await setImmediate();
      signal?.throwIfAborted();
    }
    const look = index.looks.get(kit.id);
    if (!look || (kind && look.kind !== kind) || !matches(kit, text)) continue;
    if (blocked.some(t => text.includes(t))) continue;
    const has = (word: string) => text.includes(word);
    const found = groups.filter(g => g.direct.some(has));
    const related = groups.filter(g => !found.includes(g) && g.hints.some(has));
    const visual = vector && bank ? bestView(look, vector, bank) : -1;
    if (groups.length && !found.length && !related.length && visual < 0.25) continue;
    const reasons = found.map(g => g.key);
    if (related.length) reasons.push("相关特征 · " + related[0].hints.find(has));
    if (!reasons.length && groups.length) reasons.push("图文相似");
    if (kind) reasons.unshift(kind);
    if (!reasons.length) reasons.push("档案匹配");
    hits.push({ id: kit.id, reasons: reasons.slice(0, 4),
      score: found.length * 4 + Math.min(2, related.length * 0.5) + Math.max(0, visual) });
  }
  return top(hits);
}

let cached: { key: string; rows: Map<string, Buffer> } | undefined;
export async function gridIndex() {
  const path = join(process.env.LEMO_SYNC_DIR || ".model-sync", "public-covers", "visual-grid-v1.json");
  const info = await stat(path);
  if (info.size > 64_000_000) throw Error("图库过大");
  const key = [path, info.ino, info.size, info.mtimeMs].join("|");
  if (cached?.key === key) return cached.rows;
  const rows = new Map<string, Buffer>();
  for (const [file, value] of Object.entries(JSON.parse(await readFile(path, "utf8")))) {
    if (typeof value === "string" && /^[a-z0-9+/]{256}$/i.test(value)) rows.set(file, Buffer.from(value, "base64"));
  }
  cached = { key, rows };
  return rows;
}

type Photo = { vector: Vector; bank: Map<string, Vector> } | { grid: Buffer; bank: Map<string, Buffer> };
export async function imageHits(looks: Map<string, Appearance>, photo: Photo, signal?: AbortSignal) {
  const hits: Hit[] = [];
  let seen = 0;
  for (const row of looks.values()) {
    if (seen++ % 256 === 0) {
      await setImmediate();
      signal?.throwIfAborted();
    }
    if ("vector" in photo) {
      const score = bestView(row, photo.vector, photo.bank);
      if (score >= 0.65) hits.push({ id: row.id, reasons: ["外观相似"], score });
    } else {
      let distance = Infinity;
      for (const file of row.files) {
        const grid = photo.bank.get(file);
        if (!grid) continue;
        let delta = 0;
        for (let i = 0; i < grid.length; i++) delta += Math.abs(photo.grid[i] - grid[i]);
        distance = Math.min(distance, delta / grid.length);
      }
      if (distance <= 36) hits.push({ id: row.id, reasons: ["构图与配色相近"], score: -distance });
    }
  }
  return top(hits);
}
