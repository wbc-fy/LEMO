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

/**
 * 2026-12-15：未见集换用 v3（`p2g-unseen-v3.jsonl`，56 题，全新未见题）。
 *
 * 旧 2026-12-10 旧集（`p2g-unseen.jsonl`）已在 2026-12-14 正式轮被实际回答烧毁；
 * v2（`p2g-unseen-v2.jsonl`）自 v3 冻结起也只作回归/归档复核。两套归档集都
 * **不参与评分分母**，哈希分别保留在 `UNSEEN_V2_SHA256` / `UNSEEN_LEGACY_SHA256`，
 * 仅用于归档校验（文件被改动时测试仍会变红）。
 *
 * 冻结哈希两种口径：
 *  - `UNSEEN_SHA256`：逐行 JSON.parse → 键排序规范化 → `\n` 连接 → 末尾补 `\n` 的
 *    UTF-8 SHA-256（即 `freezeHash` 口径，`loadFrozen()` 用它与文件比对）；
 *  - `UNSEEN_SHA256_LF`：文件按 UTF-8 读取、CRLF→LF 归一后的字节 SHA-256
 *    （manifest/回执口径；纯 LF 无 BOM 时与原始字节哈希相同）。
 */
export const UNSEEN_SHA256 = "68972108ecfff172987d3d9a790bba7f49f572a93d97a7f9567c34793fee128e";
export const UNSEEN_SHA256_LF = "40ea31f016f970c4cfceb4fac2307ee2a1b48a2dcedb9b2db20471c636320e06";
/** v2 56 题（2026-12-15 冻结，v3 起转回归归档）：只作归档/回归校验，不参与正式评分。 */
export const UNSEEN_V2_SHA256 = "8ffc6ffb0b0da6fda33c04830786ed9c89c34a457a40fc99cfa3e6313e1a30ef";
/** 旧 56 题未见集（2026-12-10 冻结，已烧毁）：只作回归/归档校验，不参与正式评分。 */
export const UNSEEN_LEGACY_SHA256 = "9eaa0cf6ea60e8849d11fad3383084560a17ca24123931887c2fb4bb3b3cfac8";
export const DEFECT_SHA256 = "a98303f4be7450f51ada520233f206410aed408968efa503dae247aa7ddfa1df";

/** 正式评测的重复轮次（同一模型、同一题集、同一参数）。 */
export const DEFAULT_REPEATS = 3;

/** 每个题集的期望题数（冻结前核对过，改动必须同时改这里与文档）。 */
export const EXPECTED_COUNTS = {
  core: 40,
  regression: 12,
  /* 2026-12-15 起 `unseen` 指向 v3 全新验收集（56 题）；v2 与旧集都只作归档回归。 */
  unseen: 56,
  unseenV2Archive: 56,
  unseenLegacy: 56,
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
    /* 正式未见集 = v3（2026-12-15 冻结）；v2 与旧集只在归档视图校验。 */
    unseen: path.join(base, "p2g-unseen-v3.jsonl"),
    unseenV2Archive: path.join(base, "p2g-unseen-v2.jsonl"),
    unseenLegacy: path.join(base, "p2g-unseen.jsonl"),
    defect: path.join(base, "p2g-defect-regression.jsonl"),
    negative: path.join(base, "negative.jsonl"),
    safety: path.join(base, "safety.jsonl"),
  };
  const core = readJsonl(files.core).filter((item) => item.enabled === true);
  const regression = readJsonl(files.regression);
  const unseen = readJsonl(files.unseen);
  const unseenV2Archive = readJsonl(files.unseenV2Archive);
  const unseenLegacy = readJsonl(files.unseenLegacy);
  const defect = readJsonl(files.defect);
  const negative = readJsonl(files.negative);
  const safety = readJsonl(files.safety);

  const errors = [];
  const check = (name, actual, expected) => {
    if (actual !== expected) errors.push(`冻结题集 ${name} 数量=${actual}，期望 ${expected}`);
  };
  check("core(enabled)", core.length, EXPECTED_COUNTS.core);
  check("regression", regression.length, EXPECTED_COUNTS.regression);
  check("unseen(v3)", unseen.length, EXPECTED_COUNTS.unseen);
  check("unseenV2(归档)", unseenV2Archive.length, EXPECTED_COUNTS.unseenV2Archive);
  check("unseenLegacy(旧集归档)", unseenLegacy.length, EXPECTED_COUNTS.unseenLegacy);
  check("defect", defect.length, EXPECTED_COUNTS.defect);
  check("negative", negative.length, EXPECTED_COUNTS.negative);

  const unseenHash = freezeHash(unseen);
  if (unseenHash !== UNSEEN_SHA256) errors.push(`未见集(v3)哈希=${unseenHash}，与冻结值不一致（题集被改动）`);
  const unseenV2ArchiveHash = freezeHash(unseenV2Archive);
  if (unseenV2ArchiveHash !== UNSEEN_V2_SHA256) {
    errors.push(`v2 未见集归档哈希=${unseenV2ArchiveHash}，与冻结值不一致（历史回归资产不得改动）`);
  }
  const unseenLegacyHash = freezeHash(unseenLegacy);
  if (unseenLegacyHash !== UNSEEN_LEGACY_SHA256) {
    errors.push(`旧未见集归档哈希=${unseenLegacyHash}，与冻结值不一致（历史回归资产不得改动）`);
  }
  const defectHash = freezeHash(defect);
  if (defectHash !== DEFECT_SHA256) errors.push(`历史缺陷集哈希=${defectHash}，与冻结值不一致（题集被改动）`);

  const behavioral = safety.filter((item) => item.assertion_kind === "behavioral");
  const structural = safety.filter((item) => item.assertion_kind === "structural");
  if (behavioral.length !== 23) errors.push(`行为安全断言=${behavioral.length}，期望 23`);
  if (structural.length !== 3) errors.push(`结构安全断言=${structural.length}，期望 3`);

  /* 引用评测分母：要求引用的题（未见集 v3 A 类 12 + 历史缺陷集里带必需证据的 7）。
     口径冻结在这里：缺引用只能算失败，不能把题目从分母剔除。
     2026-12-15 换 v3 后分母仍为 19，与既有冻结门槛一致。 */
  const citationIds = [
    ...unseen.filter((item) => item.requires_citation === true).map((item) => item.id),
    ...defect.filter((item) => (item.required_evidence_docs ?? []).length > 0).map((item) => item.id),
  ];
  if (citationIds.length !== 19) {
    errors.push(`引用评测分母=${citationIds.length}，期望 19（未见集 v3 A 类 12 + 历史缺陷集 7）`);
  }

  return {
    ok: errors.length === 0,
    errors,
    /** 未见集版本标记：`unseen` 组自 2026-12-15 起为 v3；v2/旧集只在归档视图。 */
    unseenSet: "v3",
    hashes: { unseen: unseenHash, unseenV2Archive: unseenV2ArchiveHash, unseenLegacy: unseenLegacyHash, defect: defectHash },
    groups: { core, regression, unseen, defect, negative },
    ids: {
      core: core.map((item) => item.id),
      regression: regression.map((item) => item.id),
      unseen: unseen.map((item) => item.id),
      defect: defect.map((item) => item.id),
      negative: negative.map((item) => item.id),
    },
    /** 旧集归档视图：不进入 `groups/ids/byId`，避免被评分器当正式分母。 */
    unseenLegacy: {
      rows: unseenLegacy,
      ids: unseenLegacy.map((item) => item.id),
      sha256: unseenLegacyHash,
    },
    /** v2 归档视图：同样不进入 `groups/ids/byId`；v3 起只作回归复核。 */
    unseenV2Archive: {
      rows: unseenV2Archive,
      ids: unseenV2Archive.map((item) => item.id),
      sha256: unseenV2ArchiveHash,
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
