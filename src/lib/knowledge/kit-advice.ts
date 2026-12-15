import { compact, type Kit } from "./public-index";

type Turn = { role: string; content: string };
type Advice = { picks: Kit[]; answer: string };
const gradeRE =
  /(?<![a-z])(mgex|hg(?:ce|uc|ac|00|bf|bd|twfm|ibo|gw|aw|fc|pg)?|rg|mg|pg|eg)(?![a-z])/gi;
const gradeOf = (s: string) =>
  s.toUpperCase().startsWith("HG") ? "HG" : s.toUpperCase();
const swap = /换个|换一|换款|还有别的|再推|再来|其他款|另一款|更便宜/;
const choose =
  /还是|推荐|选哪|怎么选|挑一|选一|买哪|入门|新手|第一盒|第一款|萌新|对比|比较|区别|适合我/;
const alternatives = /还是|对比|比较|区别|选哪|怎么选|相比|比呢|比起来|哪个好/;
const beginner = /新手|入门|萌新|第一盒|第一款|初学|第一次/;
const assembly = (k: Kit) => k.productType === "拼装";
const standard = (k: Kit) =>
  !/限定|特装|套装|电镀|透明|镀膜|クリア|セット|メッキ|プレミアム/.test(k.name);
const family = (k: Kit) =>
  compact(
    k.name
      .replace(gradeRE, "")
      .replace(/1\s*\/\s*\d+|ver\.?\s*\d+(\.\d+)?/gi, ""),
  );
const familyOf = (q: string, kits: Kit[]) =>
  [...new Set(kits.map(family))]
    .filter((f) => f.length >= 2 && compact(q).includes(f))
    .sort((a, b) => b.length - a.length)[0];

export function adviceQuery(question: string, history: Turn[]) {
  const q = question.normalize("NFKC").trim();
  if (
    /改件|涂料|工具|水贴|笔记|教程|喷笔|胶水|配色|怎么拼|怎么装|怎么修|是什么模型/.test(
      q,
    )
  )
    return;
  const follow =
    swap.test(q) ||
    /^(那|如果|和|跟|比起|这款|它)|比呢|相比|有区别|选哪个/.test(q);
  const last = history
    .slice(-6)
    .reverse()
    .find(
      (t) =>
        t.role === "user" &&
        (choose.test(t.content) || swap.test(t.content)) &&
        /模型|高达|拼装|机体|[hemrp]g/i.test(t.content),
    );
  const prior = follow && last ? last.content.normalize("NFKC") : "";
  if (!choose.test(q) && !prior) return;
  if (!choose.test(q) && !swap.test(q) && !alternatives.test(q)) return;
  const combined = prior + " " + q;
  if (!/模型|高达|拼装|机体|万代|[hemrp]g|寿屋|模寿|摩动核/i.test(combined))
    return;
  if (/多款|几款|[二两三四五2-9]款|几盒|哪些|清单|列出|多少款/.test(q)) return;
  // 宽泛的品牌列表仍交给原检索。明确要一款、给出等级或要求比较才走选型。
  if (
    !prior &&
    !beginner.test(q) &&
    !/一[盒款个只台]|1[款盒个]|[hemrp]g|怎么选|选哪|买哪|比较|对比|区别/i.test(
      q,
    )
  )
    return;
  return { q, prior, combined };
}

function price(k: Kit) {
  return k.priceJpy ? "，档案参考价 " + k.priceJpy + " 日元" : "";
}

function compare(a: Kit, b: Kit) {
  if (a.priceJpy && b.priceJpy && a.priceJpy !== b.priceJpy) {
    const diff = Math.abs(a.priceJpy - b.priceJpy);
    return (
      "按档案参考价，" +
      a.name +
      " 是 " +
      a.priceJpy +
      " 日元 [S1]，" +
      b.name +
      " 是 " +
      b.priceJpy +
      " 日元 [S2]，相差 " +
      diff +
      " 日元。"
    );
  }
  return (
    a.name +
    "（" +
    a.grade +
    " " +
    a.scale +
    "）[S1] 和 " +
    b.name +
    "（" +
    b.grade +
    " " +
    b.scale +
    "）[S2]，价格资料不足以比较。"
  );
}

// 只用公开档案能证明的条件。价格缺失不能当成免费，也不把等级推断成具体零件数。
export function advise(
  input: NonNullable<ReturnType<typeof adviceQuery>>,
  all: Kit[],
  history: Turn[],
): Advice {
  const { q, prior, combined } = input;
  const grades = (s: string) => [
    ...new Set((s.match(gradeRE) ?? []).map(gradeOf)),
  ];
  const explicit = grades(q);
  const comparing = alternatives.test(q);
  const wanted = comparing
    ? grades(combined)
    : explicit.length
      ? explicit
      : grades(prior);
  const novice = beginner.test(combined);
  const detail = /细节优先|细节多|喜欢细节|分件多|更精细|细节丰富/.test(q);
  const display = /大一点|大一些|大比例|有体量|存在感/.test(q);
  const small = /省空间|空间小|小一点|桌面/.test(q);
  const cheaper = /更便宜|更低价/.test(q);
  const scope = compact(combined).replace(/bandai/g, "万代");
  const brands = [...new Set(all.map((k) => k.brand))].filter((b) =>
    scope.includes(compact(b)),
  );
  const scale = combined
    .match(/1\s*\/\s*\d{2,4}/g)
    ?.at(-1)
    ?.replace(/\s/g, "");
  const id = combined.match(/(?<!\d)\d{7,13}(?!\d)/)?.[0];
  const budget = Number(combined.match(/(\d+)\s*(?:日元|円|jpy)/i)?.[1]);
  const recent = history
    .filter((t) => t.role === "assistant")
    .slice(-4)
    .map((t) => t.content);
  const previous = all
    .filter((k) => recent.at(-1)?.includes(k.name))
    .sort(
      (a, b) => recent.at(-1)!.indexOf(a.name) - recent.at(-1)!.indexOf(b.name),
    )[0];
  const name =
    familyOf(q, all) ||
    (comparing && previous && prior ? family(previous) : familyOf(prior, all));
  const skip = swap.test(q);
  const keywords = [
    ["扎古", "ザク"],
    ["吉姆", "ジム"],
    ["巴巴托斯", "バルバトス"],
    ["强袭自由", "ストライクフリーダム"],
    ["自由", "フリーダム"],
    ["命运", "デスティニー"],
    ["沙扎比", "サザビー"],
    ["独角兽", "ユニコーン"],
    ["风灵", "エアリアル"],
    ["元祖", "rx782"],
  ].find(
    (words) =>
      words.some((w) => q.includes(w)) ||
      (!explicit.length && words.some((w) => prior.includes(w))),
  );
  const exactSeries = combined.match(
    /\bhg(?:ce|uc|ac|bf|bd|ibo|fc|aw)\b/i,
  )?.[0];
  const candidates = all.filter(
    (k) =>
      assembly(k) &&
      (!brands.length || brands.includes(k.brand)) &&
      (!wanted.length || wanted.includes(k.grade.toUpperCase())) &&
      (!exactSeries || comparing || k.search.includes(compact(exactSeries))) &&
      (!scale || k.scale === scale) &&
      (!id || k.search.includes(id)) &&
      (!name || family(k) === name) &&
      (!keywords || keywords.some((word) => k.search.includes(word))) &&
      (!budget || (k.priceJpy != null && k.priceJpy <= budget)) &&
      (!skip || !recent.some((t) => t.includes(k.name))) &&
      (!cheaper ||
        (!!previous?.priceJpy &&
          !!k.priceJpy &&
          k.priceJpy < previous.priceJpy)) &&
      (!/不要限定|非限定/.test(q) || standard(k)),
  );
  const rank = (k: Kit) =>
    (detail && /^RG$/i.test(k.grade) ? 28 : 0) +
    (display && k.scale === "1/100" ? 28 : 0) +
    (small && k.scale === "1/144" ? 10 : 0) +
    (standard(k) ? 8 : 0) +
    (novice && /^(HG|EG)$/i.test(k.grade) ? 12 : 0) +
    (novice && k.scale === "1/144" ? 4 : 0) +
    (k.priceJpy ? 3 : 0) +
    (k.productNo ? 1 : 0) +
    (/便宜|预算|性价比/.test(q) && k.priceJpy ? 16 : 0);
  candidates.sort(
    (a, b) =>
      rank(b) - rank(a) ||
      (a.priceJpy ?? Infinity) - (b.priceJpy ?? Infinity) ||
      a.name.localeCompare(b.name, "zh-CN") ||
      a.id.localeCompare(b.id),
  );
  const none = (answer: string) => ({ picks: [], answer });
  if (/(人民币|元以内|元以下|块钱|块以内|元预算)/.test(q.replace(/日元/g, "")))
    return none(
      "档案只有部分日元参考价，无法核实人民币到手价。把你看到的两款报价发来，我可以帮你比。",
    );
  if (!candidates.length && cheaper)
    return none(
      "其他候选缺少可比的低价记录，我没法确认哪一盒更便宜。你看到的两款分别卖多少钱？",
    );
  if (!candidates.length)
    return none(
      "站内暂时没找到符合这些条件的拼装款。你愿意放宽版本、比例或预算中的哪一项？",
    );
  if (comparing && wanted.length > 1) {
    const pair = candidates
      .map(
        (a) =>
          [
            a,
            candidates.find(
              (b) => b.grade !== a.grade && family(a) === family(b),
            ),
          ] as const,
      )
      .find(([, b]) => b);
    if (!pair || !pair[1])
      return none("目前没找到这两个等级下的同款档案。你想对比哪两款具体机体？");
    const [a, b] = pair;
    const first = /^(HG|EG)$/.test(a.grade);
    return {
      picks: [a, b],
      answer:
        compare(a, b) +
        "\n\n" +
        (detail && a.grade === "RG"
          ? "你更在意细节，我会选 " +
            a.name +
            "。如果更想轻松完成第一盒，我会改选 " +
            b.name +
            "。"
          : first
            ? "第一盒我会选 " +
              a.name +
              "，先把剪件、修水口和组合练熟。如果你更想花时间处理细节，再考虑 " +
              b.name +
              "。"
            : "我会先选 " +
              a.name +
              "。" +
              (a.scale !== b.scale
                ? "如果更在意成品大小，建议先按比例核对展示空间。"
                : "两款比例相同，建议再按喜欢的造型和预算决定。")),
    };
  }
  const pick = candidates[0];
  const peer = all
    .filter(
      (k) =>
        assembly(k) &&
        k.brand === pick.brand &&
        family(k) === family(pick) &&
        k.grade !== pick.grade &&
        k.priceJpy &&
        pick.priceJpy &&
        k.priceJpy > pick.priceJpy,
    )
    .sort((a, b) => Number(a.priceJpy) - Number(b.priceJpy))[0];
  const why =
    peer && pick.priceJpy && peer.priceJpy
      ? "和同机体的 " +
        peer.grade +
        " 版相比，这款的档案参考价低 " +
        (peer.priceJpy - pick.priceJpy) +
        " 日元 [S2]。"
      : pick.scale === "1/144"
        ? "同一台机体做成 1/144，成品比 1/100 更省展示空间。"
        : pick.scale === "1/100"
          ? "同一台机体做成 1/100，比 1/144 更有展示体量。"
          : "我会先对照品番确认版本，避免买到同名的其他款。";
  const tip =
    detail && pick.grade === "RG"
      ? "你更在意细节，我会选 RG。拼装时把左右两侧的小零件分开放，方便对照说明书。"
      : display && pick.scale === "1/100"
        ? "你想要更有体量的成品，我会把 1/100 放在前面。"
        : novice && /^(HG|EG)$/.test(pick.grade) && peer?.grade === "RG"
          ? "第一次拼，我更建议先把剪件和修水口练顺。等你想挑战更细的分件，再考虑 RG。"
          : novice
            ? "第一盒建议先素组。先拿流道边角练剪切，再剪零件，留一点水口慢慢修，别一上来就贴着零件下剪。"
            : "下单前按档案里的品番核对盒侧，确认是你要的版本。";
  return {
    picks: peer ? [pick, peer] : [pick],
    answer:
      (skip ? "换一款的话，我选 " : "我推荐 ") +
      pick.brand +
      " " +
      pick.name +
      (pick.scale && !pick.name.includes(pick.scale)
        ? "（" + pick.scale + "）"
        : "") +
      price(pick) +
      " [S1]。\n\n" +
      why +
      tip,
  };
}
