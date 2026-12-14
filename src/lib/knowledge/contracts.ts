import "server-only";

import { z } from "zod";

import { KNOWLEDGE_SOURCE_TYPES } from "./source-types";

/**
 * 知识服务响应的**完整运行时校验**（R2）。
 *
 * 原则：
 * - 复用现有 zod，不新增依赖；
 * - 未知字段一律剥夺（`.strict()`），不把未声明字段当证据向下游透传；
 * - 与 Python 端契约逐字段对齐，并补上 Python 侧不强制、但客户端必须守的语义约束；
 * - `source_type` 允许 user_help / model_profile / model_guide；实际授权与类型派发
 *   仍由服务端来源注册表按 `source_id` 复核，客户端的值不作为信任依据。
 */

/** 协议上限：即使请求 top_k 更大，也不接受超过该数量的命中。 */
export const MAX_HITS = 10;
/** 单条命中摘录上限（字符）。 */
export const MAX_EXCERPT_CHARS = 2000;
/** 响应体体积上限（字节）。 */
export const MAX_BODY_BYTES = 256 * 1024;

const nonEmpty = (max: number) => z.string().min(1).max(max);
const finite = z.number().finite();
const optionalFinite = z.union([finite, z.null()]);
const optionalRank = z.union([z.number().int().min(1).max(MAX_HITS * 10), z.null()]);

/** 来源标识白名单：不允许协议、绝对路径、上级目录、反斜杠与控制字符。 */
const SOURCE_ID = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._\-/]+$/, "source_id 含非法字符")
  .refine((value) => !value.startsWith("/"), "source_id 不得是绝对路径")
  .refine((value) => !value.includes(".."), "source_id 不得含上级目录")
  .refine((value) => !value.includes("\\"), "source_id 不得含反斜杠");

const SOURCE_URL = z.union([z.string().max(500), z.null()]);

export const knowledgeHitSchema = z
  .object({
    chunk_id: nonEmpty(64),
    doc_id: nonEmpty(64),
    section: z.string().max(200),
    excerpt: z.string().min(1).max(MAX_EXCERPT_CHARS),
    // 来源类型：站内帮助 / 模型档案 / 制作资料。最终以服务端按 source_id 派发为准。
    source_type: z.enum(KNOWLEDGE_SOURCE_TYPES),
    source_id: SOURCE_ID,
    source_url: SOURCE_URL,
    source_updated_at: z.union([z.string().max(40), z.null()]),
    score: finite,
    matched_terms: z.number().int().min(0).max(1000),
    keyword_score: optionalFinite,
    vector_score: optionalFinite,
    rank_keyword: optionalRank,
    rank_vector: optionalRank,
  })
  .strict();

export const knowledgeResponseSchema = z
  .object({
    status: z.enum(["ok", "empty"]),
    evidence_status: z.enum(["sufficient", "insufficient", "conflict", "none"]),
    index_version: nonEmpty(200),
    hits: z.array(knowledgeHitSchema).max(MAX_HITS),
    message: z.union([z.string().max(500), z.null()]),
    clarify_prompt: z.union([z.string().max(500), z.null()]),
    boundary_note: z.union([z.string().max(500), z.null()]),
    request_id: z.union([z.string().max(80), z.null()]),
  })
  .strict();

export type KnowledgeHitPayload = z.infer<typeof knowledgeHitSchema>;
export type KnowledgeResponsePayload = z.infer<typeof knowledgeResponseSchema>;

export type ParseFailure =
  | { ok: false; reason: "body_too_large" }
  | { ok: false; reason: "schema_error"; detail: string }
  | { ok: false; reason: "semantic_error"; detail: string };

/**
 * 语义一致性（协议层不可表达、但必须拒绝的组合）：
 * - `empty` ⇔ 无命中，且 evidence_status 必须是 `none`；
 * - `ok` 必须有命中，**唯一例外**是 conflict + 空命中（澄清型响应，合法契约）；
 * - chunk_id 不得重复。
 */
export function checkSemantics(payload: KnowledgeResponsePayload, topK: number): string | null {
  if (payload.hits.length > topK) return `hits 数量 ${payload.hits.length} 超过请求 top_k ${topK}`;

  if (payload.status === "empty") {
    if (payload.hits.length !== 0) return "status=empty 却带有命中";
    if (payload.evidence_status !== "none") return `status=empty 但 evidence_status=${payload.evidence_status}`;
  } else {
    const conflictWithoutHits = payload.evidence_status === "conflict" && payload.hits.length === 0;
    if (payload.hits.length === 0 && !conflictWithoutHits) return "status=ok 却没有命中";
    if (payload.evidence_status === "none") return "status=ok 但 evidence_status=none";
  }

  const seen = new Set<string>();
  for (const hit of payload.hits) {
    if (seen.has(hit.chunk_id)) return `chunk_id 重复：${hit.chunk_id}`;
    seen.add(hit.chunk_id);
  }
  return null;
}

/** 解析响应文本：先做体积上限，再做结构校验，最后做语义校验。 */
export function parseKnowledgeBody(
  text: string,
  topK: number,
): { ok: true; payload: KnowledgeResponsePayload } | ParseFailure {
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { ok: false, reason: "body_too_large" };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: "schema_error", detail: "响应不是合法 JSON" };
  }
  const parsed = knowledgeResponseSchema.safeParse(json);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, reason: "schema_error", detail: `${first?.path.join(".") ?? "?"}: ${first?.message ?? ""}` };
  }
  const semantic = checkSemantics(parsed.data, topK);
  if (semantic) return { ok: false, reason: "semantic_error", detail: semantic };
  return { ok: true, payload: parsed.data };
}
