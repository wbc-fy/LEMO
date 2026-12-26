import lexicon from "./appearance-words.json";
import links from "./player-relations.json";
import { featureWords } from "./kit-chinese";

const children: Record<string, string[]> = links.children;
const related: Record<string, string[]> = links.related;
export function descendants(term: string) {
  const found = new Set([term]);
  for (const key of found)
    for (const sub of Object.hasOwn(children, key) ? children[key] : [])
      found.add(sub);
  return [...found];
}
const wordsFor = (key: string) => descendants(key).flatMap(featureWords);
const keyOf = (s: string) => featureWords(s)[0];
export function queryGroups(input: string[][]) {
  const seen = new Set<string>();
  const groups = [];
  for (const group of input) {
    // 一个偏好只计一次；规划器附带的宽泛译词不能冲淡更具体的原词。
    const keys = [...new Set(group.map(keyOf))];
    const known = keys.filter(
      (k) => featureWords(k).length > 1 || Object.hasOwn(children, k),
    );
    const key =
      known.find(
        (k) => !known.some((x) => x !== k && descendants(k).includes(x)),
      ) ?? keys[0];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const direct = known.length ? wordsFor(key) : group;
    const hints = Object.hasOwn(related, key)
      ? related[key].flatMap(wordsFor)
      : [];
    groups.push({
      key,
      direct: [...new Set(direct)].sort((a, b) => b.length - a.length),
      hints: [...new Set(hints)],
    });
  }
  return groups;
}
export function expandFilter(terms: string[] = []) {
  return [...new Set(terms.flatMap((t) => wordsFor(keyOf(t))))];
}

const phrases = Object.entries(lexicon)
  .flatMap(([key, aliases]) =>
    [key, ...aliases].map((word) => ({
      key,
      word: word.normalize("NFKC").toLowerCase(),
    })),
  )
  .filter(({ word }) => word.length > 1)
  .sort((a, b) => b.word.length - a.word.length);
// 最长词优先，保留原句中的否定、指代和条件范围给规划模型判断。
export function conceptHints(question: string) {
  let rest = question.normalize("NFKC").toLowerCase();
  const found = new Set<string>();
  for (const { key, word } of phrases) {
    const pos = rest.indexOf(word);
    if (
      pos < 0 ||
      (/^[a-z]/.test(word) && /[a-z]/.test(rest[pos - 1] ?? "")) ||
      (/[a-z]$/.test(word) && /[a-z]/.test(rest[pos + word.length] ?? ""))
    )
      continue;
    found.add(key);
    rest = rest.replaceAll(word, "　");
    if (found.size === 12) break;
  }
  return [...found];
}

// 配色、图片质感无法证实工艺的缺席，严格排除时保留待核候选但不发首选标记。
const finishes = new Set(
  ["电镀", "涂装", "成型色", "消光", "镜面", "光泽", "珠光"].flatMap(
    descendants,
  ),
);
export function unverifiedFinish(excluded: Iterable<string>, text: string) {
  const source = text.toLowerCase();
  return [...new Set([...excluded].map(keyOf))].filter(
    (k) =>
      finishes.has(k) &&
      !featureWords(k).some((t) =>
        ["非", "不含", "无", "未采用", "不是", "without ", "not "].some(
          (prefix) => source.includes(prefix + t.toLowerCase()),
        ),
      ),
  );
}

export function startsNewSelection(question: string) {
  if (/(?:不要|别|不必)(?:清空|重置|换个需求)/.test(question)) return false;
  const explicit =
    /(?:清空|重置|取消|去掉|不用|不考虑).{0,20}(?:全部|所有|之前的|上面的)(?:条件|要求|偏好|限制)|(?:前面|之前|上面)的?(?:要求|条件|限制)全部取消|换个需求|换个话题/.test(
      question,
    );
  const fresh =
    /^(?:现在|这次|那我|我)?(?:改看|换个题材|换个品类|重新选款)/.test(
      question.trim(),
    ) &&
    !/保留|沿用|不变|还是要|仍然|依然|除了|其余|照旧|同样|刚才那|这两款|预算还是/.test(
      question,
    );

  return explicit || fresh;
}

// “别把甲当成乙”要求核对依据，不代表排除甲、乙。其他分句明确排除的词仍保留。
export function exclusionsFor(question: string, planned: string[]) {
  const caution =
    /(?:别把|不要把|不能把|别将|不要将)[^，。！？；,!?;]{1,36}?(?:当作|当成|等同于|说成)[^，。！？；,!?;]{1,24}/g;
  const compared = new Set(
    conceptHints(question.match(caution)?.join("，") ?? ""),
  );
  const rest = conceptHints(question.replace(caution, ""));
  // 重置后只允许新问题中明确否定的概念。模型可能把“取消工艺限制”误填成排除所有工艺。
  if (startsNewSelection(question)) {
    const negatives = question
      .replace(caution, "")
      .split(/[，。！？；,!?;\n]/)
      .filter(
        (part) =>
          /(?:不要|不想|不喜欢|不考虑|不接受|不能有|不能带|拒绝|排除|避开|别来|别选|别带|讨厌|无)/.test(
            part,
          ) && !/(?:不要|不用|取消|移除|不再)排除/.test(part),
      )
      .join("，");
    const terms = new Set(conceptHints(negatives));
    planned = planned.filter(
      (t) =>
        terms.has(keyOf(t)) ||
        negatives.toLowerCase().includes(t.toLowerCase()),
    );
  }
  const keep = new Set(
    planned.filter((t) => !compared.has(keyOf(t)) || rest.includes(keyOf(t))),
  );
  for (const m of question.matchAll(
    /(?:不要|排除|不接受|拒绝)(?:任何)?([^，。！？；,!?;]{1,18})(?=[，。！？；,!?;]|$)/g,
  )) {
    const term = keyOf(m[1].trim());
    if (finishes.has(term)) keep.add(term);
  }
  return [...keep];
}

// 单款分句中把明确的多图词说成仅单图（或反向）时，用该款的原始标签替代错误分句。
// 跨款比较、混合证据句无法唯一定位，不凭相邻记录猜测。
export function checkedVisualReply(
  reply: string,
  records: Map<string, { title: string; visual: string }>,
) {
  return reply.replace(/[^。！？；\n]+/g, (clause) => {
    // 同句可同时提两款。对“某特征的多图证据更齐”按最近的前置引用逐项核对。
    // 名称命中、单图线索、近邻排名均不能证明多图一致。
    clause = clause.replace(
      /的?多图(?:证据|依据|印证|支持)(?:更齐全|更齐|更充分|更明确|更强|很强|充分|确凿|很足|更足|扎实)/g,
      (claim, offset: number) => {
        const before = clause.slice(0, offset);
        const id = [...before.matchAll(/\[(S\d+)\]/g)].at(-1)?.[1];
        const local = before.split(/[，,：:]/).at(-1) ?? "";
        if (!id || /并非|没有|谈不上|缺乏|不能|未见|不算/.test(local))
          return claim;
        const record = records.get(id);
        if (!record) return claim;
        const term = phrases.find(({ word }) =>
          local.toLowerCase().endsWith(word),
        );
        if (!term) return claim;
        const multi = record.visual.match(/多图一致：([^。；\n]+)/)?.[1] ?? "";
        if (conceptHints(multi).includes(term.key)) return claim;
        return "只能作为选款参考，尚无多图一致标签印证";
      },
    );
    const ids = [...clause.matchAll(/\[(S\d+)\]/g)];
    if (new Set(ids.map((m) => m[1])).size !== 1) return clause;
    const record = records.get(ids[0][1]);
    if (!record || /并非|不是|未见|不能|没有|缺乏/.test(clause)) return clause;
    const split = record.visual.split("单图线索：");
    const multi = split[0]
      .replace(/^多图一致：/, "")
      .replace(/。$/, "")
      .split("、")
      .filter(Boolean);
    const single = split[1]?.split("、") ?? [];
    const only =
      /(?:只|仅|只有|仅有|只是|仅是|只在|只出现在|只见于|仅见于|仅在|仅为|只来自)(?:于|有|为)?单图/.test(
        clause,
      );
    const many =
      /多图(?:一致|支持|印证|确认|可见|都有|均有|都能)|(?:多张|多幅)(?:图|照片)(?:均|都|中)/.test(
        clause,
      );
    if (
      only === many ||
      (many && clause.includes("单图")) ||
      (only && clause.includes("多图"))
    )
      return clause;
    const tokens = (only ? multi : single).filter(
      (t) => t && clause.includes(t),
    );
    if (
      !tokens.length ||
      (!/(?:都|均|全)(?:有|是|获|在|由)?多图|多图(?:都|均|一致)[有含为]|(?:多张|多幅)图(?:都|均)/.test(
        clause,
      ) &&
        (only ? single : multi).some((t) => t && clause.includes(t)))
    )
      return clause;
    return record.title + " " + ids[0][0] + "，图库标签为" + record.visual;
  });
}
