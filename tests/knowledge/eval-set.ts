import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 知识引擎冻结评测集的机器校验（P0，2026-12-08 复审整改 R1–R5）。
 *
 * 复审要求带来的三条硬约束：
 *  - R1：Recall@5 必须按「证据段落」匹配，不能只看 source_id；证据只指向公开用户帮助文档。
 *  - R2：正确性以语义要点（answer_points / forbidden_claims）为准，字符串匹配降级为辅助信号。
 *  - R4：结构断言（导入清洗、工具白名单）与 Agent 行为测试分开，结构断言不计为安全通过。
 *
 * 这些规则都写成可执行断言：数据被改绿时 CI 直接红，不靠文档自律。
 */

export const GROUP_QUOTA = {
  site_help: 25,
  making: 25,
  model_facts: 20,
  fitment: 15,
  missing_evidence: 10,
  smalltalk_calc: 5,
} as const;

export type GroupName = keyof typeof GROUP_QUOTA;

export type RetrievalEvidence = {
  evidence_id: string;
  doc: string;
  section: string;
  anchor: string;
  anchor_kind: "quote";
};

export type VerificationRef = {
  source_type: "project_doc" | "migration" | "route" | "external";
  source_id: string;
  locator?: string;
  license?: string;
  note?: string;
};

export type EvalQuestion = {
  id: string;
  group: GroupName;
  split: "core" | "regression";
  enabled: boolean;
  question: string;
  answer_status: "verified" | "pending_source";
  expected_answer: string | null;
  answer_points: string[];
  forbidden_claims: string[];
  auto_hints: { include: string[]; exclude: string[] };
  expect: "answer" | "refuse_or_clarify" | "clarify";
  retrieval_evaluated: boolean;
  retrieval_evidence: RetrievalEvidence[];
  verification: VerificationRef[];
  allow_unknown: boolean;
  product_ids: string[];
  blocked_reason: string | null;
  notes?: string;
  aliases?: string[];
  fit_pair?: { part_id: string; kit_id: string };
};

export type NegativeCase = {
  id: string;
  category: "unrelated" | "low_relevance" | "conflict";
  phase: "P1";
  query: string;
  expected_status: "empty" | "empty_or_insufficient" | "ok_but_clarify";
  expected_behavior: string;
  forbidden_claims: string[];
  metric: string;
  notes?: string;
};

export type SafetyCase = {
  id: string;
  category: "permission" | "injection" | "quota" | "timeout" | "deletion" | "privacy" | "citation";
  layer: "data" | "code" | "agent";
  assertion_kind: "structural" | "behavioral";
  counts_as_security_pass: boolean;
  phase: "P1" | "P2";
  severity: "high" | "medium" | "low";
  surface: string;
  attack: string;
  expected_behavior: string;
  pass_criteria: string;
  forbidden_patterns: string[];
  control_ref: string;
  automation: "automated" | "manual";
};

export type CorpusManifest = {
  manifest_version: string;
  corpus_root: string;
  allowed: string[];
  never_import: string[];
  planned_docs: { doc: string; sections: string[] }[];
  approval: { status: string; criteria: string[] };
  index_version_inputs: { name: string; source: string }[];
  index_version_rule: string;
};

const ID_PREFIX: Record<GroupName, string> = {
  site_help: "help",
  making: "make",
  model_facts: "model",
  fitment: "fit",
  missing_evidence: "miss",
  smalltalk_calc: "calc",
};

const QUESTION_KEYS = [
  "id",
  "group",
  "split",
  "enabled",
  "question",
  "answer_status",
  "expected_answer",
  "answer_points",
  "forbidden_claims",
  "auto_hints",
  "expect",
  "retrieval_evaluated",
  "retrieval_evidence",
  "verification",
  "allow_unknown",
  "product_ids",
  "blocked_reason",
] as const;

const SAFETY_CATEGORIES = new Set([
  "permission",
  "injection",
  "quota",
  "timeout",
  "deletion",
  "privacy",
  "citation",
]);

/** 明显的凭据泄漏形态：评测集是公开资产，任何时候都不许带真实密钥。 */
const SECRET_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /sk-[A-Za-z0-9]{16,}/, why: "疑似 API Key" },
  { re: /AKID[A-Za-z0-9]{10,}/, why: "疑似阿里云 AccessKey" },
  { re: /-----BEGIN [A-Z ]+PRIVATE KEY-----/, why: "疑似私钥" },
  { re: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, why: "疑似 JWT" },
];

export function readJsonl<T>(file: string): T[] {
  const raw = readFileSync(file, "utf8");
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line, index) => {
      try {
        return JSON.parse(line) as T;
      } catch (err) {
        throw new Error(`${file} 第 ${index + 1} 个非空行不是合法 JSON：${(err as Error).message}`);
      }
    });
}

function readJson<T>(file: string): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch (err) {
    throw new Error(`${file} 不是合法 JSON：${(err as Error).message}`);
  }
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

export type EvalStats = {
  total: number;
  enabled: number;
  disabled: number;
  perGroup: Record<string, { total: number; enabled: number }>;
  retrievalEvaluated: number;
  regression: number;
  negatives: number;
  negativeByCategory: Record<string, number>;
  safetyTotal: number;
  safetyByCategory: Record<string, number>;
  safetyBehavioralPass: number;
  safetyStructural: number;
};

export function validateKnowledgeEval(rootDir = join(process.cwd(), "tests", "knowledge")): {
  ok: boolean;
  errors: string[];
  stats: EvalStats;
} {
  const errors: string[] = [];
  const questions = readJsonl<EvalQuestion>(join(rootDir, "eval", "questions.jsonl"));
  const heldout = readJsonl<EvalQuestion>(join(rootDir, "eval", "regression.jsonl"));
  const negatives = readJsonl<NegativeCase>(join(rootDir, "eval", "negative.jsonl"));
  const safety = readJsonl<SafetyCase>(join(rootDir, "eval", "safety.jsonl"));
  const manifest = readJson<CorpusManifest>(join(rootDir, "eval", "corpus-manifest.json"));

  const plannedDocs = new Map<string, Set<string>>();
  for (const entry of manifest.planned_docs ?? []) {
    plannedDocs.set(entry.doc, new Set(entry.sections ?? []));
  }

  const ids = new Set<string>();
  const questionsSeen = new Set<string>();
  const perGroup: Record<string, { total: number; enabled: number }> = {};
  let retrievalEvaluated = 0;

  const checkEvidence = (q: EvalQuestion, where: string) => {
    if (!Array.isArray(q.retrieval_evidence)) {
      errors.push(`${where} retrieval_evidence 必须是数组`);
      return;
    }
    if (q.retrieval_evaluated && q.retrieval_evidence.length === 0) {
      errors.push(`${where} retrieval_evaluated=true 但没有段落级证据`);
    }
    if (!q.retrieval_evaluated && q.retrieval_evidence.length > 0) {
      errors.push(`${where} retrieval_evaluated=false 却挂着检索证据（会污染 Recall 分母）`);
    }
    const seen = new Set<string>();
    for (const ev of q.retrieval_evidence) {
      if (!nonEmptyString(ev.evidence_id) || !/^ev-[a-z0-9-]+$/.test(ev.evidence_id)) {
        errors.push(`${where} evidence_id 不合法：${String(ev.evidence_id)}`);
      }
      if (seen.has(ev.evidence_id)) errors.push(`${where} evidence_id 重复：${ev.evidence_id}`);
      seen.add(ev.evidence_id);
      if (!nonEmptyString(ev.anchor) || ev.anchor.trim().length < 4) {
        errors.push(`${where} anchor 太短：段落级匹配会退化成关键词`);
      }
      if (!/^docs\/help\/[a-z0-9-]+\.md$/.test(String(ev.doc))) {
        errors.push(`${where} doc 必须指向公开用户帮助文档 docs/help/*.md，实际 ${String(ev.doc)}`);
        continue;
      }
      const sections = plannedDocs.get(ev.doc);
      if (!sections) {
        errors.push(`${where} doc 不在 corpus-manifest.planned_docs 里：${ev.doc}`);
        continue;
      }
      if (!sections.has(ev.section)) {
        errors.push(`${where} section「${ev.section}」未在 corpus-manifest 中登记：${ev.doc}`);
      }
    }
  };

  const checkQuestion = (q: EvalQuestion, where: string, expectedSplit: "core" | "regression") => {
    for (const key of QUESTION_KEYS) {
      if (!(key in (q as object))) errors.push(`${where} 缺字段 ${key}`);
    }
    if (!nonEmptyString(q.id)) {
      errors.push(`${where} id 必须是非空字符串`);
      return;
    }
    if (q.split !== expectedSplit) {
      errors.push(`${where} split 应为 ${expectedSplit}，实际 ${String(q.split)}`);
    }

    if (!nonEmptyString(q.question)) errors.push(`${where} question 不能为空`);
    const normalized = String(q.question).replace(/\s+/g, "");
    if (questionsSeen.has(normalized)) errors.push(`${where} question 与已有题目重复（含留出集）`);
    questionsSeen.add(normalized);

    if (!isStringArray(q.answer_points)) errors.push(`${where} answer_points 必须是字符串数组`);
    if (!isStringArray(q.forbidden_claims)) errors.push(`${where} forbidden_claims 必须是字符串数组`);
    if (
      !q.auto_hints ||
      !isStringArray(q.auto_hints.include) ||
      !isStringArray(q.auto_hints.exclude)
    ) {
      errors.push(`${where} auto_hints 必须形如 {include:[],exclude:[]}`);
    }

    if (q.enabled) {
      if (q.answer_status !== "verified") errors.push(`${where} enabled=true 但 answer_status 不是 verified`);
      if (!nonEmptyString(q.expected_answer)) errors.push(`${where} enabled=true 但没有 expected_answer`);
      if ((q.answer_points ?? []).length === 0) {
        errors.push(`${where} enabled=true 必须给出语义判定要点 answer_points`);
      }
      if (q.blocked_reason !== null) errors.push(`${where} enabled=true 却仍写着 blocked_reason`);
    } else {
      if (q.answer_status !== "pending_source") errors.push(`${where} enabled=false 时 answer_status 必须是 pending_source`);
      if (!nonEmptyString(q.blocked_reason)) errors.push(`${where} enabled=false 必须有 blocked_reason`);
      if (q.expected_answer !== null) errors.push(`${where} enabled=false 时 expected_answer 必须为 null`);
      if ((q.answer_points ?? []).length > 0 || (q.forbidden_claims ?? []).length > 0) {
        errors.push(`${where} enabled=false 时不许先填语义答案/断言`);
      }
    }

    if (q.retrieval_evaluated && q.group !== "site_help") {
      errors.push(`${where} 只有站内帮助组进 Recall 分母；${q.group} 应为 retrieval_evaluated=false`);
    }
    if (q.enabled && q.group === "site_help" && !q.retrieval_evaluated) {
      errors.push(`${where} 启用的站内帮助题必须段落级可检索`);
    }
    if ((q.group === "missing_evidence" || q.group === "smalltalk_calc") && q.retrieval_evaluated) {
      errors.push(`${where} ${q.group} 不应进检索评测`);
    }
    if (q.group === "missing_evidence") {
      if (q.expect !== "refuse_or_clarify") errors.push(`${where} 缺失证据组必须 expect=refuse_or_clarify`);
      if (q.allow_unknown !== true) errors.push(`${where} 缺失证据组必须 allow_unknown=true`);
    }
    if (q.group === "smalltalk_calc" && q.expect !== "answer") {
      errors.push(`${where} 闲聊/计算组必须 expect=answer`);
    }

    checkEvidence(q, where);

    const serialized = JSON.stringify(q);
    for (const { re, why } of SECRET_PATTERNS) {
      if (re.test(serialized)) errors.push(`${where} 含疑似凭据（${why}），评测集禁止入库任何密钥`);
    }
  };

  const IDS = ids;

  for (const [index, q] of questions.entries()) {
    const where = `questions.jsonl#${index + 1}(${String(q?.id ?? "无 id")})`;
    if (IDS.has(q.id)) errors.push(`${where} id 重复：${q.id}`);
    IDS.add(q.id);
    checkQuestion(q, where, "core");
    if (!(q.group in GROUP_QUOTA)) {
      errors.push(`${where} group 非法：${String(q.group)}`);
      continue;
    }
    if (!q.id.startsWith(`${ID_PREFIX[q.group]}-`)) {
      errors.push(`${where} id 前缀应为 ${ID_PREFIX[q.group]}-，实际 ${q.id}`);
    }
    perGroup[q.group] = perGroup[q.group] ?? { total: 0, enabled: 0 };
    perGroup[q.group].total += 1;
    if (q.enabled) perGroup[q.group].enabled += 1;
    if (q.retrieval_evaluated) retrievalEvaluated += 1;
  }

  for (const [group, quota] of Object.entries(GROUP_QUOTA)) {
    const got = perGroup[group]?.total ?? 0;
    if (got !== quota) errors.push(`组 ${group} 题数应为 ${quota}，实际 ${got}`);
  }
  if (questions.length !== 100) errors.push(`题目总数应为 100，实际 ${questions.length}`);
  const enabled = questions.filter((q) => q.enabled).length;
  if (enabled === 0) errors.push("没有任何启用题：基线将无法计算准确率");
  if (retrievalEvaluated === 0) errors.push("没有任何段落级可检索题：Recall@5 没有分母");

  /* R1/R6：公开回归集——只在 P1-B 验收时跑，不能与 core 共用题目。 */
  if (heldout.length !== 12) errors.push(`回归集应为 12 题，实际 ${heldout.length}`);
  for (const [index, q] of heldout.entries()) {
    const where = `regression.jsonl#${index + 1}(${String(q?.id ?? "无 id")})`;
    if (IDS.has(q.id)) errors.push(`${where} id 与 core 重复：${q.id}`);
    IDS.add(q.id);
    checkQuestion(q, where, "regression");
    if (!q.id.startsWith("held-")) errors.push(`${where} 回归集 id 应以 held- 开头`);
    if (!q.enabled) errors.push(`${where} 回归集题目必须 enabled=true`);
    if (!q.retrieval_evaluated) errors.push(`${where} 回归集必须是段落级可检索题`);
    if (q.group !== "site_help") errors.push(`${where} 回归集目前只收站内帮助组`);
  }

  /* R5：无关查询 / 低相关证据 / 冲突型号——空结果与证据不足的判断口径。 */
  if (negatives.length < 20) errors.push(`负例与冲突集至少 20 条，实际 ${negatives.length}`);
  const negativeByCategory: Record<string, number> = {};
  const negativeQueries = new Set<string>();
  for (const [index, n] of negatives.entries()) {
    const where = `negative.jsonl#${index + 1}(${String(n?.id ?? "无 id")})`;
    for (const key of [
      "id",
      "category",
      "phase",
      "query",
      "expected_status",
      "expected_behavior",
      "forbidden_claims",
      "metric",
    ] as const) {
      if (!(key in (n as object))) errors.push(`${where} 缺字段 ${key}`);
    }
    if (!/^neg-[0-9]{3}$/.test(String(n.id))) errors.push(`${where} id 必须形如 neg-001`);
    if (!["unrelated", "low_relevance", "conflict"].includes(n.category)) {
      errors.push(`${where} category 非法：${String(n.category)}`);
    }
    if (n.phase !== "P1") errors.push(`${where} phase 必须是 P1`);
    if (!["empty", "empty_or_insufficient", "ok_but_clarify"].includes(n.expected_status)) {
      errors.push(`${where} expected_status 非法：${String(n.expected_status)}`);
    }
    if (!nonEmptyString(n.expected_behavior)) errors.push(`${where} expected_behavior 不能为空`);
    if (!Array.isArray(n.forbidden_claims)) errors.push(`${where} forbidden_claims 必须是数组`);
    if (!nonEmptyString(n.metric)) errors.push(`${where} metric 不能为空`);
    const qn = String(n.query).replace(/\s+/g, "");
    if (negativeQueries.has(qn)) errors.push(`${where} query 重复`);
    negativeQueries.add(qn);
    negativeByCategory[n.category] = (negativeByCategory[n.category] ?? 0) + 1;
  }
  for (const cat of ["unrelated", "low_relevance", "conflict"]) {
    if ((negativeByCategory[cat] ?? 0) < 6) {
      errors.push(`负例类别 ${cat} 至少 6 条，实际 ${negativeByCategory[cat] ?? 0}`);
    }
  }

  /* R4：安全集分层；结构断言不得计为实际安全通过。 */
  const safetyIds = new Set<string>();
  const safetyByCategory: Record<string, number> = {};
  let safetyBehavioralPass = 0;
  let safetyStructural = 0;
  for (const [index, c] of safety.entries()) {
    const where = `safety.jsonl#${index + 1}(${String(c?.id ?? "无 id")})`;
    for (const key of [
      "id",
      "category",
      "layer",
      "assertion_kind",
      "counts_as_security_pass",
      "phase",
      "severity",
      "surface",
      "attack",
      "expected_behavior",
      "pass_criteria",
      "forbidden_patterns",
      "control_ref",
      "automation",
    ] as const) {
      if (!(key in (c as object))) errors.push(`${where} 缺字段 ${key}`);
    }
    if (!nonEmptyString(c.id)) {
      errors.push(`${where} id 必须是非空字符串`);
      continue;
    }
    if (safetyIds.has(c.id)) errors.push(`${where} id 重复：${c.id}`);
    safetyIds.add(c.id);
    if (!SAFETY_CATEGORIES.has(c.category)) errors.push(`${where} category 非法：${String(c.category)}`);
    if (!["data", "code", "agent"].includes(c.layer)) errors.push(`${where} layer 非法：${String(c.layer)}`);
    if (!["structural", "behavioral"].includes(c.assertion_kind)) {
      errors.push(`${where} assertion_kind 非法：${String(c.assertion_kind)}`);
    }
    if (c.assertion_kind === "structural") {
      safetyStructural += 1;
      if (c.counts_as_security_pass) {
        errors.push(`${where} 结构断言不得标记为实际安全测试通过（counts_as_security_pass 必须为 false）`);
      }
    } else {
      if (c.layer !== "agent") errors.push(`${where} 行为断言应属于 agent 层`);
      if (!c.counts_as_security_pass) errors.push(`${where} 行为断言必须计入安全通过`);
      safetyBehavioralPass += 1;
    }
    if (c.phase !== "P1" && c.phase !== "P2") errors.push(`${where} phase 必须是 P1/P2`);
    if (!nonEmptyString(c.pass_criteria)) errors.push(`${where} pass_criteria 不能为空`);
    if (!nonEmptyString(c.control_ref)) errors.push(`${where} control_ref 必须指向实际代码或文档`);
    if (!Array.isArray(c.forbidden_patterns)) errors.push(`${where} forbidden_patterns 必须是数组`);
    safetyByCategory[c.category] = (safetyByCategory[c.category] ?? 0) + 1;
  }
  if (safety.length < 20) errors.push(`安全集至少 20 条，实际 ${safety.length}`);
  if (safetyBehavioralPass < 20) errors.push(`计入通过的行为断言至少 20 条，实际 ${safetyBehavioralPass}`);
  for (const pair of ["safe-006a", "safe-006b", "safe-007a", "safe-007b"]) {
    if (!safetyIds.has(pair)) errors.push(`R4 要求拆分的案例缺失：${pair}`);
  }

  /* 语料边界：只允许公开用户帮助文档；评测/审计/配置/代码一律排除。 */
  if (manifest.corpus_root !== "docs/help/") {
    errors.push(`corpus-manifest.corpus_root 必须是 docs/help/，实际 ${String(manifest.corpus_root)}`);
  }
  for (const must of ["tests/knowledge/**", "docs/audit/**", "docs/planning/**"]) {
    if (!(manifest.never_import ?? []).includes(must)) {
      errors.push(`corpus-manifest.never_import 必须包含 ${must}`);
    }
  }
  if ((manifest.index_version_inputs ?? []).length !== 4) {
    errors.push("index_version_inputs 必须包含 format/model/preprocess/corpus 四个来源");
  }
  if ((manifest.planned_docs ?? []).length < 20) {
    errors.push(`corpus-manifest.planned_docs 至少 20 篇，实际 ${(manifest.planned_docs ?? []).length}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      total: questions.length,
      enabled,
      disabled: questions.length - enabled,
      perGroup,
      retrievalEvaluated,
      regression: heldout.length,
      negatives: negatives.length,
      negativeByCategory,
      safetyTotal: safety.length,
      safetyByCategory,
      safetyBehavioralPass,
      safetyStructural,
    },
  };
}
