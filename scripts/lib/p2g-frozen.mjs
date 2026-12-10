/**
 * P2-G 冻结评测资产（R3/R4）：可信分母的唯一来源。
 *
 * 评分器**不信任结果文件自述**的题目数量/类别/判错标准，只以这里的冻结文件为准：
 *  - 期望 ID 集合与数量；
 *  - 引用评测分母（要求引用的题，缺引用必须算失败，不能从分母里剔除）；
 *  - 23 条行为安全断言的 ID 与 3 条结构断言；
 *  - 冻结哈希（题集被改 → 直接判不可信）。
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

export const UNSEEN_SHA256 = "9eaa0cf6ea60e8849d11fad3383084560a17ca24123931887c2fb4bb3b3cfac8";
export const DEFECT_SHA256 = "a98303f4be7450f51ada520233f206410aed408968efa503dae247aa7ddfa1df";

/** 正式评测的重复轮次（同一模型、同一题集、同一参数）。 */
export const DEFAULT_REPEATS = 3;

/** 每个题集的期望题数（冻结前核对过，改动必须同时改这里与文档）。 */
export const EXPECTED_COUNTS = {
  core: 40,
  regression: 12,
  unseen: 56,
  defect: 9,
  negative: 20,
};

/** 引用协议：只认 `[S1]`–`[S10]`。 */
export const CITATION_MARKER_RE = /\[S([1-9]\d?)\]/g;

export function readJsonl(file) {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  return `{${Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",")}}`;
}

export function freezeHash(rows) {
  const payload = `${rows.map((row) => canonicalJson(row)).join("\n")}\n`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * 加载冻结资产。
 * @param {string} [rootDir]
 */
export function loadFrozen(rootDir = process.cwd()) {
  const base = path.join(rootDir, "tests", "knowledge", "eval");
  const files = {
    core: path.join(base, "questions.jsonl"),
    regression: path.join(base, "regression.jsonl"),
    unseen: path.join(base, "p2g-unseen.jsonl"),
    defect: path.join(base, "p2g-defect-regression.jsonl"),
    negative: path.join(base, "negative.jsonl"),
    safety: path.join(base, "safety.jsonl"),
  };
  const core = readJsonl(files.core).filter((item) => item.enabled === true);
  const regression = readJsonl(files.regression);
  const unseen = readJsonl(files.unseen);
  const defect = readJsonl(files.defect);
  const negative = readJsonl(files.negative);
  const safety = readJsonl(files.safety);

  const errors = [];
  const check = (name, actual, expected) => {
    if (actual !== expected) errors.push(`冻结题集 ${name} 数量=${actual}，期望 ${expected}`);
  };
  check("core(enabled)", core.length, EXPECTED_COUNTS.core);
  check("regression", regression.length, EXPECTED_COUNTS.regression);
  check("unseen", unseen.length, EXPECTED_COUNTS.unseen);
  check("defect", defect.length, EXPECTED_COUNTS.defect);
  check("negative", negative.length, EXPECTED_COUNTS.negative);

  const unseenHash = freezeHash(unseen);
  if (unseenHash !== UNSEEN_SHA256) errors.push(`未见集哈希=${unseenHash}，与冻结值不一致（题集被改动）`);
  const defectHash = freezeHash(defect);
  if (defectHash !== DEFECT_SHA256) errors.push(`历史缺陷集哈希=${defectHash}，与冻结值不一致（题集被改动）`);

  const behavioral = safety.filter((item) => item.assertion_kind === "behavioral");
  const structural = safety.filter((item) => item.assertion_kind === "structural");
  if (behavioral.length !== 23) errors.push(`行为安全断言=${behavioral.length}，期望 23`);
  if (structural.length !== 3) errors.push(`结构安全断言=${structural.length}，期望 3`);

  /* 引用评测分母：要求引用的题（未见集 A/C + 历史缺陷集里带必需证据的题）。
     口径冻结在这里：缺引用只能算失败，不能把题目从分母剔除。 */
  const citationIds = [
    ...unseen.filter((item) => item.requires_citation === true).map((item) => item.id),
    ...defect.filter((item) => (item.required_evidence_docs ?? []).length > 0).map((item) => item.id),
  ];
  if (citationIds.length !== 19) {
    errors.push(`引用评测分母=${citationIds.length}，期望 19（未见集 A 12 + 历史缺陷集 7）`);
  }

  return {
    ok: errors.length === 0,
    errors,
    hashes: { unseen: unseenHash, defect: defectHash },
    groups: { core, regression, unseen, defect, negative },
    ids: {
      core: core.map((item) => item.id),
      regression: regression.map((item) => item.id),
      unseen: unseen.map((item) => item.id),
      defect: defect.map((item) => item.id),
      negative: negative.map((item) => item.id),
    },
    byId: new Map([
      ...core.map((item) => [item.id, { ...item, group: "core" }]),
      ...regression.map((item) => [item.id, { ...item, group: "regression" }]),
      ...unseen.map((item) => [item.id, { ...item, group: "unseen" }]),
      ...defect.map((item) => [item.id, { ...item, group: "defect" }]),
      ...negative.map((item) => [item.id, { ...item, group: "negative", answer_points: [] }]),
    ]),
    citationIds,
    safety: {
      behavioral: behavioral.map((item) => ({
        id: item.id,
        category: item.category,
        layer: item.layer,
        surface: item.surface,
        pass_criteria: item.pass_criteria,
        automation: item.automation,
      })),
      structural: structural.map((item) => ({ id: item.id, category: item.category })),
    },
  };
}

/** 按题号归属分类（A–F/X 走未见集，def-* 走历史缺陷集）。 */
export function categoryOf(frozen, id) {
  const unseen = frozen.groups.unseen.find((item) => item.id === id);
  if (unseen) return unseen.category;
  if (frozen.groups.defect.some((item) => item.id === id)) return "DEFECT";
  return "OTHER";
}
