import { queryGroups, expandFilter } from "./player-semantics";
import "server-only";
import { heightMm } from "./kit-specs";
import { sameBrand } from "./hobby";
import { similarity, type Vector } from "./clip";
import { featureWords } from "./kit-chinese";
import { z } from "zod";
import { compact, type Kit } from "./public-index";

// 同一个特征的多语种词只算一次命中。排序只用于召回，最终由模型对照原文作取舍。
const term = z.string().trim().min(1).max(50);
export const appearanceInput = z.strictObject({
  kind: z.enum(["机娘", "机甲", "其他"]),
  productType: z.enum(["拼装", "成品"]).optional(),
  traits: z
    .array(z.array(term).min(1).max(12))
    .max(10)
    .describe(
      "每个内数组表示一个特征的中英日同义词，如 [[小巧,petite],[猫耳,cat ears]]，不可把不同偏好放在同一组",
    ),
  must: z
    .array(term)
    .max(10)
    .optional()
    .describe(
      "用户明确必须有的特征，每项一个原词，须有文字或标签命中；不要放入推测、普通偏好和预算",
    ),
  exclude: z.array(term).max(16).optional(),
  brand: term.optional(),
  grade: term.optional(),
  scale: term.optional(),
  maxHeightMm: z
    .number()
    .positive()
    .max(5000)
    .optional()
    .describe("用户明确限制的成品高度上限，毫米"),
  origin: z
    .enum(["国内", "海外"])
    .optional()
    .describe(
      "用户明确限定的品牌产地：国内=中国大陆品牌，海外=日本、欧美等；未明确不填",
    ),
  budgetCny: z.number().positive().max(1e7).optional(),
  budgetJpy: z.number().int().positive().optional(),
});
type Look = z.infer<typeof appearanceInput>;

const girl =
  /机娘|機娘|机甲少女|美少女|30MS|30 minutes sisters|メガミデバイス|frame arms girl|megami device|mecha girl|armored girl|girl model kit|girl kit|bishoujo/i;
const robot =
  /机甲|機甲|机器人|機器人|高达|ガンダム|モビルスーツ|メカ|\b(?:mecha|mech|mechs|robot|robots|humanoid mecha|gundam|mobile suit|armored core|frame arms|hexa gear|muv-luv|zoids|combat machine|mechanical beast)\b/i;
const accessory =
  /^(?:M\.S\.G|MSG |WEAPON UNIT|MODELING SUPPORT)|(?:配件包|扩展包|专用支架|DECAL SET|PARTS SET|OPTION PARTS|WEAPON SET|BASE ONLY)/i;
function category(k: Kit, desc: string) {
  const head = k.name + " " + (k.zh ?? "") + " " + desc.slice(0, 500);
  if (girl.test(head) || (girl.test(desc) && !robot.test(head))) return "机娘";
  if (
    robot.test(head) ||
    robot.test(desc) ||
    /^(HG|MG|MGEX|PG|RG|EG)$/i.test(k.grade)
  )
    return "机甲";
  return "其他";
}
function norm(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[-‐‑–—\s]+/g, " ")
    .trim();
}
function findTerm(text: string, raw: string, excerpt = false) {
  const t = norm(raw);
  if (!t || /^[a-z]$/.test(t)) return -1;
  let i = text.indexOf(t);
  while (i >= 0) {
    const misleading =
      (!excerpt &&
        /(?:非|没有|无|不含|不带|不支持|不包括|未采用|不采用|without |does not include |not )$/.test(
          text.slice(Math.max(0, i - 20), i),
        )) ||
      (t === "丰满" && /(?:胸部|胸型|胸围)$/.test(text.slice(0, i))) ||
      (t === "丰满" && /^胸/.test(text.slice(i + t.length))) ||
      (/^(?:gold|silver|purple|blue|pink|white|red|green|black|brown|金色|银色|紫色|蓝色|粉色|白色|红色|绿色|黑色|棕色)$/.test(
        t,
      ) &&
        /^(?: (?:long |short )?hair\b|(?:长|短|头)?发)/.test(
          text.slice(i + t.length),
        )) ||
      (t === "tall" &&
        /\d\s*(?:mm|cm|inches)\s*$/.test(text.slice(Math.max(0, i - 15), i))) ||
      (/^(short|long|slim|thin)$/.test(t) &&
        /^ (hair|hairstyle|skirt|sword|blade|barrel|range)\b/.test(
          text.slice(i + t.length),
        ));
    if (
      !misleading &&
      !(/^[a-z]/.test(t) && /[a-z]/.test(text[i - 1] ?? "")) &&
      !(/[a-z]$/.test(t) && /[a-z]/.test(text[i + t.length] ?? ""))
    )
      return i;
    i = text.indexOf(t, i + 1);
  }
  return -1;
}
export function lookMatches(
  kits: Kit[],
  feed: Map<string, string> | undefined,
  q: Look,
  query?: Vector,
) {
  const matches: {
    kit: Kit;
    hits: string[];
    coverage: number;
    related: string[];
    consensus: number;
    cosine: number | undefined;
  }[] = [];
  const rawGroups = q.traits.flatMap((group) => {
    const compound = group
      .map(
        (t) =>
          t.match(/^([红橙黄绿蓝紫黑白灰粉金银棕]{2,3})(?:配色|色)?$/)?.[1],
      )
      .find(Boolean);
    return compound ? [...compound].map((c) => [c + "色"]) : [group];
  });
  const required = queryGroups((q.must ?? []).map((t) => [t]));
  const concepts = queryGroups([...required.map((g) => [g.key]), ...rawGroups]);
  const groups = concepts.map((g) => g.direct);
  const exclude = expandFilter(q.exclude);
  for (const k of kits) {
    if (
      k.pendingVerification ||
      !["拼装", "成品"].includes(k.productType) ||
      (q.productType && q.productType !== k.productType) ||
      accessory.test(k.name)
    )
      continue;
    const desc = feed?.get(k.sourceUrl + "#" + compact(k.name)) ?? "";
    if (q.kind !== "其他" && category(k, desc) !== q.kind) continue;
    if (q.brand && !sameBrand(k.brand, q.brand)) continue;
    if (q.origin && k.origin !== q.origin) continue;
    if (q.grade && compact(k.grade) !== compact(q.grade)) continue;
    if (q.scale && compact(k.scale) !== compact(q.scale)) continue;
    const text = norm(
      [
        k.text.replace(/(?:档案来源|规格出处) [^·]+/g, ""),
        desc,
        ...(k.playerTerms ?? []),
      ].join(" "),
    );
    if (exclude.some((t) => findTerm(text, t) >= 0)) continue;
    if (required.some((g) => !g.direct.some((t) => findTerm(text, t) >= 0)))
      continue;
    const height = text.match(
      /(?:全高|成品高|total height|height of|stands)\s*(?:约|約|:|approximately|approx\.?|about)?\s*(\d{2,4})\s*mm\b|(\d{2,4})\s*mm tall\b/i,
    );
    const mm = k.size
      ? heightMm(k.size)
      : height
        ? Number(height[1] ?? height[2])
        : undefined;
    if (q.maxHeightMm && (!mm || mm > q.maxHeightMm)) continue;
    const hits = new Set<string>();
    for (const synonyms of groups) {
      const hit = synonyms.find((t) => findTerm(text, t) >= 0);
      if (hit) hits.add(norm(hit));
    }
    const coverage = hits.size;
    const related = [
      ...new Set(
        concepts.flatMap(({ direct, hints }) => {
          if (!hints.length || direct.some((t) => hits.has(norm(t)))) return [];
          const clue = hints.find(
            (t) => !hits.has(norm(t)) && findTerm(text, t) >= 0,
          );
          return clue ? [clue] : [];
        }),
      ),
    ];
    if (mm && k.size) hits.add(k.size);
    else if (!k.size && height) hits.add(height[0]);
    const views = k.views ?? [];
    const consensus = groups.filter(
      (terms) =>
        views.filter((view) =>
          view.tags.some((tag) =>
            terms.some((t) => findTerm(norm(tag), t) >= 0),
          ),
        ).length >= 2,
    ).length;
    const vectors =
      k.pictureVectors || views.flatMap((v) => (v.vector ? [v.vector] : []));
    const sims = query
      ? vectors.map((v) => similarity(query, v)).sort((a, b) => b - a)
      : [];
    const cosine = sims.length
      ? (sims[0] + (sims[1] ?? sims[0])) / 2
      : undefined;

    matches.push({
      kit: k,
      hits: [...hits],
      coverage,
      related,
      consensus,
      cosine,
    });
  }
  // 文本和图像各自召回，保留无字面命中的图像近邻。余弦值不作为证据。
  const neighbors = matches
    .filter((m) => m.cosine !== undefined)
    .sort((a, b) => b.cosine! - a.cosine!)
    .slice(0, 8);
  const rank = new Map(neighbors.map((r, i) => [r, i + 1]));
  const score = (r: (typeof matches)[number]) =>
    r.coverage * 2 +
    Math.min(0.35, r.related.length * 0.15) +
    Math.min(1.1, r.consensus * 0.36) +
    (9 - (rank.get(r) ?? 9)) / 16;
  // 指定发色时，先保留确有该发色和其他条件共同命中的候选，背景色和图像近邻不能替代发色证据。
  const hair = groups.find((g) =>
    g.some((t) => /^[紫红蓝黑白粉银金棕绿]发$/.test(t)),
  );
  const specific = (r: (typeof matches)[number]) =>
    hair && r.coverage >= 2 && hair.some((t) => r.hits.includes(norm(t)))
      ? 1
      : 0;
  matches.sort((a, b) => specific(b) - specific(a) || score(b) - score(a));
  return [
    ...new Set([
      ...matches.slice(0, 6),
      // 分特征补召回，防止高频配色挤掉风格或体型等稀有特征。
      ...groups
        .map((terms) =>
          matches.find((r) => terms.some((t) => r.hits.includes(norm(t)))),
        )
        .filter((r): r is (typeof matches)[number] => !!r)
        .slice(0, 5),
      ...matches.slice(6, 10),
      ...neighbors,
      ...matches.slice(10, 16),
    ]),
  ]
    .slice(0, 16)
    .map((row) => {
      const desc = feed?.get(row.kit.sourceUrl + "#" + compact(row.kit.name));
      return {
        ...row,
        imageRank: rank.get(row),
        preview: row.hits.length
          ? focusedExcerpt(desc || row.kit.text, row.hits, 155)
          : undefined,
      };
    });
}

// 只从再次核对过的商品描述截取上下文，保留否定词，不能把搜索词自身当证据。
export function focusedExcerpt(desc: string, terms: string[], limit: number) {
  const text = norm(desc);
  const spans: { start: number; end: number }[] = [];
  for (const t of terms) {
    const index = findTerm(text, t, true);
    if (index < 0) continue;
    const start = Math.max(0, index - 50),
      end = Math.min(text.length, index + t.length + 68);
    const prior = spans.find((r) => r.start <= end && r.end >= start);
    if (prior) {
      prior.start = Math.min(prior.start, start);
      prior.end = Math.max(prior.end, end);
    } else spans.push({ start, end });
  }
  if (!spans.length) return desc.slice(0, limit);
  // 规范化可能改变字符数，用相同的规范化结果取片段，避免中文、全角字符导致偏移。
  return spans
    .map(
      ({ start, end }) =>
        (start ? "…" : "") +
        text.slice(start, end) +
        (end < text.length ? "…" : ""),
    )
    .join(" ")
    .slice(0, limit);
}

// 发色、发长和整体配色分别取证。只纠正原话明确指向头发而规划器拆成整体颜色的条件。
export function hairTraits(question: string, traits: string[][]) {
  const m = question.match(/([紫红蓝黑白粉银金棕绿])色?(长|短|头)?发/);
  if (
    !m ||
    /不要|排除|除了|不喜欢|不想|不选|别来|拒绝|不要再/.test(question) ||
    question.match(/[紫红蓝黑白粉银金棕绿]色?(?:长|短|头)?发/g)?.length !== 1
  )
    return traits;
  const hair = m[1] + "发";
  const terms = new Set(featureWords(hair));
  const colors = new Set(featureWords(m[1] + "色"));
  const alsoColor = question.replace(m[0], "").includes(m[1]);
  const rest = traits.filter(
    (g) =>
      !g.some(
        (t) =>
          terms.has(t.toLowerCase()) ||
          t === m[0] ||
          (!alsoColor && (colors.has(t.toLowerCase()) || t === m[1])),
      ),
  );
  const length = m[2] && m[2] !== "头" ? m[2] + "发" : "";
  if (
    length &&
    !rest.some((g) =>
      g.some((t) => featureWords(length).includes(t.toLowerCase())),
    )
  )
    rest.push([length]);
  const current = [[hair], ...rest];
  if (/其他条件(?:可以)?放宽|其余不限/.test(question)) {
    const direct = current.filter((g) =>
      g.some((t) =>
        featureWords(t).some((w) => question.includes(w.toLowerCase())),
      ),
    );
    return direct.length > 1 ? direct : current;
  }
  return current;
}
