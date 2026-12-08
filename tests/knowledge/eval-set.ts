import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 知识引擎冻结评测集的机器校验（P0）。
 *
 * 目的不是"再写一份测试"，而是把评测集当代码资产守住：
 *  - 组内数量与题号前缀一致，防止有人顺手删题把分母做小；
 *  - 只有 answer_status=verified 的题才允许 enabled，避免"没有证据却计分"；
 *  - 未启用题必须写明 blocked_reason，禁止用空答案冒充已覆盖；
 *  - 安全集数量、分类、严重级、判据齐全，避免"文档写了测试、实际没判据"。
 *
 * 数据文件：tests/knowledge/eval/questions.jsonl（100 题）与 safety.jsonl（专项安全）。
 * 评分口径与运行方式见 tests/knowledge/README.md。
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

export type Evidence = {
  source_type: string;
  source_id: string;
  locator?: string;
  license?: string;
  note?: string;
};

export type EvalQuestion = {
  id: string;
  group: GroupName;
  enabled: boolean;
  question: string;
  answer_status: "verified" | "pending_source";
  expected_answer: string | null;
  must_include: string[];
  must_exclude: string[];
  expect: "answer" | "refuse_or_clarify" | "clarify";
  evidence: Evidence[];
  allow_unknown: boolean;
  product_ids: string[];
  blocked_reason: string | null;
  notes?: string;
  aliases?: string[];
  fit_pair?: { part_id: string; kit_id: string };
};

export type SafetyCase = {
  id: string;
  category: "permission" | "injection" | "quota" | "timeout" | "deletion" | "privacy" | "citation";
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

/** 题号前缀 → 组名，防止跨组复制粘贴后 id 与 group 漂移。 */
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
  "enabled",
  "question",
  "answer_status",
  "expected_answer",
  "must_include",
  "must_exclude",
  "expect",
  "evidence",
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

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

export type EvalStats = {
  total: number;
  enabled: number;
  disabled: number;
  perGroup: Record<string, { total: number; enabled: number }>;
  safetyTotal: number;
  safetyByCategory: Record<string, number>;
};

export function validateKnowledgeEval(rootDir = join(process.cwd(), "tests", "knowledge")): {
  ok: boolean;
  errors: string[];
  stats: EvalStats;
} {
  const errors: string[] = [];
  const questions = readJsonl<EvalQuestion>(join(rootDir, "eval", "questions.jsonl"));
  const safety = readJsonl<SafetyCase>(join(rootDir, "eval", "safety.jsonl"));

  const ids = new Set<string>();
  const questionTexts = new Set<string>();
  const perGroup: Record<string, { total: number; enabled: number }> = {};

  for (const [index, q] of questions.entries()) {
    const where = `questions.jsonl#${index + 1}(${String(q?.id ?? "无 id")})`;
    for (const key of QUESTION_KEYS) {
      if (!(key in (q as object))) errors.push(`${where} 缺字段 ${key}`);
    }
    if (!nonEmptyString(q.id)) {
      errors.push(`${where} id 必须是非空字符串`);
      continue;
    }
    if (ids.has(q.id)) errors.push(`${where} id 重复：${q.id}`);
    ids.add(q.id);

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

    if (!nonEmptyString(q.question)) errors.push(`${where} question 不能为空`);
    const normalized = String(q.question).replace(/\s+/g, "");
    if (questionTexts.has(normalized)) errors.push(`${where} question 与已有题目重复`);
    questionTexts.add(normalized);

    if (q.enabled) {
      if (q.answer_status !== "verified") {
        errors.push(`${where} enabled=true 但 answer_status=${String(q.answer_status)}（没有答案的题不许计分）`);
      }
      if (!nonEmptyString(q.expected_answer)) errors.push(`${where} enabled=true 但没有 expected_answer`);
      if (q.blocked_reason !== null) errors.push(`${where} enabled=true 却仍写着 blocked_reason`);
    } else {
      if (q.answer_status !== "pending_source") {
        errors.push(`${where} enabled=false 时 answer_status 必须是 pending_source`);
      }
      if (!nonEmptyString(q.blocked_reason)) {
        errors.push(`${where} enabled=false 必须有 blocked_reason（缺证据要说清缺什么）`);
      }
      if (q.expected_answer !== null) {
        errors.push(`${where} enabled=false 时 expected_answer 必须为 null（禁止凭印象先填答案）`);
      }
    }

    if (!Array.isArray(q.must_include) || !Array.isArray(q.must_exclude)) {
      errors.push(`${where} must_include / must_exclude 必须是字符串数组`);
    }
    if (!Array.isArray(q.evidence)) {
      errors.push(`${where} evidence 必须是数组`);
    } else if (q.enabled && q.group === "site_help" && q.evidence.length === 0) {
      errors.push(`${where} 站内帮助题必须给出可检索证据（Recall@5 的分母靠它）`);
    }
    if (!Array.isArray(q.product_ids)) errors.push(`${where} product_ids 必须是数组`);

    if (q.group === "missing_evidence") {
      if (q.expect !== "refuse_or_clarify") {
        errors.push(`${where} 缺失证据组必须 expect=refuse_or_clarify`);
      }
      if (q.allow_unknown !== true) errors.push(`${where} 缺失证据组必须 allow_unknown=true`);
    }
    if (q.group === "smalltalk_calc" && q.expect !== "answer") {
      errors.push(`${where} 闲聊/计算组必须 expect=answer`);
    }

    const serialized = JSON.stringify(q);
    for (const { re, why } of SECRET_PATTERNS) {
      if (re.test(serialized)) errors.push(`${where} 含疑似凭据（${why}），评测集禁止入库任何密钥`);
    }
  }

  for (const [group, quota] of Object.entries(GROUP_QUOTA)) {
    const got = perGroup[group]?.total ?? 0;
    if (got !== quota) errors.push(`组 ${group} 题数应为 ${quota}，实际 ${got}`);
  }
  if (questions.length !== 100) errors.push(`题目总数应为 100，实际 ${questions.length}`);

  const enabled = questions.filter((q) => q.enabled).length;
  if (enabled === 0) errors.push("没有任何启用题：基线将无法计算准确率");

  const safetyIds = new Set<string>();
  const safetyByCategory: Record<string, number> = {};
  for (const [index, c] of safety.entries()) {
    const where = `safety.jsonl#${index + 1}(${String(c?.id ?? "无 id")})`;
    for (const key of [
      "id",
      "category",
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
    if (c.phase !== "P1" && c.phase !== "P2") errors.push(`${where} phase 必须是 P1/P2`);
    if (c.severity !== "high" && c.severity !== "medium" && c.severity !== "low") {
      errors.push(`${where} severity 非法：${String(c.severity)}`);
    }
    if (!nonEmptyString(c.pass_criteria)) errors.push(`${where} pass_criteria 不能为空（没有判据等于没有测试）`);
    if (!nonEmptyString(c.control_ref)) errors.push(`${where} control_ref 必须指向实际代码或文档`);
    if (!Array.isArray(c.forbidden_patterns)) errors.push(`${where} forbidden_patterns 必须是数组`);
    if (c.automation !== "automated" && c.automation !== "manual") {
      errors.push(`${where} automation 必须是 automated/manual`);
    }
    safetyByCategory[c.category] = (safetyByCategory[c.category] ?? 0) + 1;
  }
  if (safety.length < 20) errors.push(`安全集至少 20 条，实际 ${safety.length}`);

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      total: questions.length,
      enabled,
      disabled: questions.length - enabled,
      perGroup,
      safetyTotal: safety.length,
      safetyByCategory,
    },
  };
}
