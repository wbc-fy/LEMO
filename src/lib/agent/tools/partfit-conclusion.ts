import type { FitStatus, PartFitChoice, PartFitEvidenceType, PartFitItem, PartFitOutput } from "./partfit";

/**
 * 确定性适配结论（2026-12-15 所有者令）：明确适配查询在工具成功后直接出结论，不再走第二轮模型总结。
 *
 * 契约：
 * - **纯函数、无 IO**：只看 PartFitOutput 里的结构化字段，不联网、不读环境、不调用模型；
 * - **不重新判定四态**：状态只来自服务端公开记录；本模块只做排序与措辞；
 * - **不读 `evidenceSummary` 自由文本**：证据类型只认 `evidenceType`/`evidenceDate`/`evidenceText`；
 * - **身份只读 `identity`**：机体/改件不会因为调用方参数顺序或内部兜底而对调；
 * - **不暴露内部实现**：不出现 argsSwapped/参数对调/工具名等实现细节；
 * - 文本规则：中文、无 emoji、无颜文字、≤1200 字、不含 `[S#]` 引用标记（这是工具结论，不是文档引用）；
 * - `unavailable` 或没有可输出内容 → 返回 null，交回模型/既有确定性收尾。
 */

const MAX_CONCLUSION_LENGTH = 1200;
const MAX_CONCLUSION_ITEMS = 8;
const MAX_EVIDENCE_TEXT = 80;
const MAX_AMBIGUOUS_CHOICES = 3;

/** 结论的展开顺序：confirmed > conditional > incompatible > unverified。 */
const STATUS_PRIORITY: Record<FitStatus, number> = {
  confirmed: 0,
  conditional: 1,
  incompatible: 2,
  unverified: 3,
};

const STATUS_LABEL: Record<FitStatus, string> = {
  confirmed: "已确认",
  conditional: "有条件适配",
  incompatible: "不适配",
  unverified: "未确认",
};

const EVIDENCE_LABEL: Record<PartFitEvidenceType, string> = {
  verified: "运营实测",
  author: "作者声明",
  lead: "仅线索",
  none: "无记录",
};

/** 文档引用标记（本结论不是文档回答，不许出现）。 */
const CITATION = /\[S\d+\]/gi;
/** 控制字符会破坏单行可读性。 */
const CONTROL = /[\u0000-\u001f\u007f]+/g;
/** 输出不允许 emoji / 变体选择符 / 零宽连接符。 */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(CITATION, "")
    .replace(EMOJI, "")
    .replace(CONTROL, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max).trim() : text;
}

function identityOf(item: PartFitItem): string {
  const kitName = clean(item.identity?.kitName || item.kitName, 80);
  const partTitle = clean(item.identity?.partTitle || item.partTitle, 80);
  if (!kitName && !partTitle) return "未提供机体/改件名称";
  if (!kitName) return `改件“${partTitle}”`;
  if (!partTitle) return `机体“${kitName}”`;
  return `${kitName} ↔ ${partTitle}`;
}

/**
 * 单条结论：身份 + 四态中文名 + 安装条件 + 证据类型/摘要（verified 带日期）+ 站内详情链接。
 * 四态的硬措辞集中在这里，避免被模型或调用方弱化。
 */
function itemLine(index: number, item: PartFitItem): string {
  const status = STATUS_LABEL[item.fitStatus] ?? "状态未知";
  const sentences: string[] = [`${index}. ${identityOf(item)}：${status}。`];

  const conditions = clean(item.conditions, 120);
  sentences.push(`条件：${conditions || "无额外条件"}。`);
  if (item.fitStatus === "conditional") sentences.push("未满足条件时不能直接安装。");
  if (item.fitStatus === "incompatible") sentences.push("有反证，不适配。");
  if (item.fitStatus === "unverified") sentences.push("仅线索，不得当作兼容。");

  const evidenceText = clean(item.evidenceText, MAX_EVIDENCE_TEXT);
  const date =
    item.evidenceType === "verified" && item.evidenceDate ? `（${clean(item.evidenceDate, 10)}）` : "";
  sentences.push(`证据：${EVIDENCE_LABEL[item.evidenceType] ?? "无记录"}${date}${evidenceText ? `，${evidenceText}` : ""}。`);

  const url = clean(item.url, 120);
  if (url) sentences.push(`详情：${url}`);
  return sentences.join("");
}

function byStatusPriority(items: PartFitItem[]): PartFitItem[] {
  return [...items].sort((a, b) => (STATUS_PRIORITY[a.fitStatus] ?? 9) - (STATUS_PRIORITY[b.fitStatus] ?? 9));
}

function okConclusion(output: PartFitOutput): string {
  if (output.items.length === 0) return "";
  const header = "站内公开适配记录结论（四态与证据均来自服务端公开记录，不推断、不升级）：";
  const footer = "以上仅为站内公开记录；下单前请以作品页与机体详情页的最新说明为准。";
  const lines = [header];
  let length = header.length;
  let rendered = 0;
  /* 预留页脚与“另有 N 条”的预算，保证整段不超过 1200 字 */
  const reserved = footer.length + 72;

  for (const item of byStatusPriority(output.items).slice(0, MAX_CONCLUSION_ITEMS)) {
    const line = itemLine(rendered + 1, item);
    if (rendered > 0 && length + line.length + reserved > MAX_CONCLUSION_LENGTH) break;
    lines.push(line);
    length += line.length + 1;
    rendered += 1;
  }

  const remaining = output.items.length - rendered;
  if (remaining > 0) lines.push(`（另有 ${remaining} 条记录未在结论里展开，可缩小查询范围再查。）`);
  lines.push(footer);
  return lines.join("\n");
}

function choiceLabel(choice: PartFitChoice): string {
  return clean(choice.label, 80);
}

function ambiguousConclusion(output: PartFitOutput): string {
  const all = output.choices ?? [];
  const choices = all.slice(0, MAX_AMBIGUOUS_CHOICES);
  const lines = ["适配查询命中多个候选，需要你确认具体是哪一个；确认身份前不认定适配对象："];
  if (choices.length === 0) {
    lines.push("（候选信息缺失，请补充完整型号或标题后再查。）");
  } else {
    choices.forEach((choice, index) => lines.push(`${index + 1}. ${choiceLabel(choice)}`));
  }
  if (all.length > choices.length) lines.push(`（共 ${all.length} 个候选，此处只列前 ${choices.length} 个。）`);
  lines.push("请回复候选序号或完整型号/标题后再查。");
  return lines.join("\n");
}

const NO_RECORD = "没有记录不等于不适配，不能据此判断兼容或不兼容。";

function emptyConclusion(output: PartFitOutput): string {
  /* 空结果原因只看既有语义：已解析出的机体/改件（output.kit/part）与工具 disclaimer 的说明句。 */
  const note = output.disclaimer.split("\n").slice(1).join(" ").trim();
  const kitName = clean(output.kit?.name, 80);
  const partTitle = clean(output.part?.title, 80);
  const pair = [kitName ? `机体“${kitName}”` : "", partTitle ? `改件“${partTitle}”` : ""]
    .filter(Boolean)
    .join("与");

  if (/公开机体目录里找到匹配的机体/.test(note)) {
    return `站内公开机体目录里没有找到匹配的机体，因此无法给出适配结论；${NO_RECORD}请换用完整型号或官方名称再查。`;
  }
  if (/已发布改件里找到匹配的标题/.test(note)) {
    return `站内已发布改件里没有找到匹配的改件（未发布/草稿不会出现），因此无法给出适配结论；${NO_RECORD}`;
  }
  if (/没有对应的已发布适配记录/.test(note) || kitName || partTitle) {
    const target = pair || "查询目标";
    return `已找到${target}，但站内没有对应的已发布适配记录；${NO_RECORD}`;
  }
  return `站内没有找到与查询匹配的机体或改件，无法给出适配结论；${NO_RECORD}`;
}

/**
 * 生成确定性适配结论。
 * - status="ok" 且有 items → 四态逐条结论；
 * - status="empty" → 区分找不到机体 / 找不到改件 / 找到双方但无公开适配记录；
 * - status="ambiguous" → 列候选（最多 3 个）并要求确认，不认定身份；
 * - status="unavailable" 或无内容 → null。
 */
export function buildPartFitConclusion(output: PartFitOutput): string | null {
  if (!output || typeof output !== "object") return null;

  let text: string;
  switch (output.status) {
    case "ok":
      text = okConclusion(output);
      break;
    case "ambiguous":
      text = ambiguousConclusion(output);
      break;
    case "empty":
      text = emptyConclusion(output);
      break;
    default:
      return null;
  }

  const compact = text.replace(/\n{3,}/g, "\n\n").trim();
  if (!compact) return null;
  return compact.length > MAX_CONCLUSION_LENGTH ? compact.slice(0, MAX_CONCLUSION_LENGTH) : compact;
}
