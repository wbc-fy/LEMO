import type { KnowledgeSourceType } from "./source-types";

/**
 * 引用元数据的**可共享类型与客户端形状校验**（P2-E / P3）。
 *
 * 注意：这里不做授权判断（客户端没有来源注册表，也不应该把注册表打进首屏 bundle）。
 * 服务端在 SSE 输出与历史读取时负责授权/重建标题与链接；客户端只做形状与安全 href 兜底。
 * 历史引用没有 `sourceType` 字段，按 `user_help` 兼容。
 */

export type CitationSource = {
  /** 服务端生成的编号，形如 "S1"（正文里展示为 [S1]） */
  marker: string;
  /** 公开文档标题（服务端按授权清单重建） */
  title: string;
  /** 证据所在章节 */
  section: string;
  /** 实际注入模型的摘录 */
  excerpt: string;
  /** 可信站内来源链接（/help 或 /models/<slug>） */
  href: string;
  /** 服务端核验的文档标识，例如 docs/help/publish-note.md */
  sourceId: string;
  /** 来源类型；历史数据缺省按 user_help 处理 */
  sourceType: KnowledgeSourceType;
};

/** 单条回答最多展示的来源数：与证据总量预算同一量级，防超大 JSON。 */
export const MAX_CITATIONS = 10;

/** 只接受 S1–S10；正文/SSE/历史统一用无方括号形式。 */
export function citationMarkerNumber(marker: string): number | null {
  const match = /^\[?S([1-9]\d?)\]?$/.exec((marker ?? "").trim());
  if (!match) return null;
  const number = Number(match[1]);
  return number >= 1 && number <= MAX_CITATIONS ? number : null;
}

/**
 * 只允许真实存在的站内资料链接：
 * - `/help` 及帮助页锚点；
 * - `/models/<slug>`（模型档案或制作资料页，slug 形状与服务端路由一致）。
 * 拒绝协议、外部域与 javascript。
 */
export function isSafeCitationHref(href: string): boolean {
  const value = (href ?? "").trim();
  if (value === "/help" || /^\/help#[A-Za-z0-9_-]{1,40}$/.test(value)) return true;
  return /^\/models\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/** 兼容旧名；语义已扩为站内资料链接。 */
export const isSafeHelpHref = isSafeCitationHref;

function readSourceType(value: unknown): KnowledgeSourceType {
  return value === "model_profile" || value === "model_guide" ? value : "user_help";
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * 客户端兜底：SSE / 历史接口返回的引用先按形状收窄，非法 href、超长文本、重复编号直接丢弃。
 * 服务端已经做过授权校验；这里防的是传输/存储损坏，不替代服务端授权。
 */
export function normalizeClientCitations(value: unknown): CitationSource[] {
  if (!Array.isArray(value)) return [];
  const out: CitationSource[] = [];
  const seen = new Set<number>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const number = citationMarkerNumber(String(row.marker ?? ""));
    if (number === null || seen.has(number)) continue;
    const href = String(row.href ?? "");
    if (!isSafeCitationHref(href)) continue;
    const title = cleanText(row.title, 120);
    const section = cleanText(row.section, 200);
    const excerpt = cleanText(row.excerpt, 2000);
    const sourceId = cleanText(row.sourceId, 200);
    if (!title || !section || !excerpt || !sourceId) continue;
    seen.add(number);
    const sourceType = readSourceType(row.sourceType);
    // 模型来源的 href 必须是 /models/<slug>，帮助来源保持 /help*；形状不一致直接丢弃。
    const expectedPrefix = sourceType === "user_help" ? "/help" : "/models/";
    if (!href.startsWith(expectedPrefix)) continue;
    out.push({ marker: `S${number}`, title, section, excerpt, href, sourceId, sourceType });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}
