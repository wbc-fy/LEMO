import "server-only";

import { MAX_CITATIONS, citationMarkerNumber, type CitationSource } from "./citation-types";
import type { EvidenceItemOut } from "./evidence";
import type { KnowledgeSourceType } from "./source-types";
import { authorizedSource } from "./sources";

/**
 * 服务端引用元数据（P2-E / R4）：
 * - 客户端只需要展示字段（marker/title/section/excerpt/href/sourceId）；
 * - indexVersion 仅保留在**服务端审计/持久化**层，不进入 SSE 与历史接口；
 * - title/href/sourceId/sourceType 由站内授权注册表重建，不采用模型输出或 source_url；
 * - 读取时重新授权，撤权来源丢弃（历史引用不能绕过新授权）；
 * - 历史数据只有 user_help（旧引用无 sourceType 字段），缺省按 user_help 兼容。
 */

/** 服务端审计层引用（持久化时保留 indexVersion）。 */
export type AuditCitation = CitationSource & {
  /** 证据对应索引版本；仅服务端审计使用，不返回客户端 */
  indexVersion: string;
};

function cleanText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

/** 去掉仅服务端审计用的字段，生成客户端引用对象。 */
export function toClientCitations(citations: AuditCitation[]): CitationSource[] {
  return citations.map(({ indexVersion, ...client }) => client);
}

/**
 * 从证据与最终注入编号生成审计引用列表。
 * `injectedMarkers` 必须来自 `buildAnswerContext().evidenceMarkers`（预算裁剪后的最终集合）。
 */
export function buildCitations(
  items: EvidenceItemOut[],
  injectedMarkers: string[],
  indexVersion: string,
): AuditCitation[] {
  const version = cleanText(indexVersion, 200);
  if (!version) return [];
  const allowed = new Set(
    injectedMarkers.map((marker) => citationMarkerNumber(marker)).filter((n): n is number => n !== null),
  );
  const out: AuditCitation[] = [];
  for (const item of items) {
    const number = citationMarkerNumber(item.marker);
    if (number === null || !allowed.has(number)) continue;
    out.push({
      marker: `S${number}`,
      title: item.title,
      section: item.section,
      excerpt: item.excerpt,
      href: item.href,
      sourceId: item.sourceId,
      sourceType: item.sourceType,
      indexVersion: version,
    });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}

/**
 * 历史读取时的**二次授权校验**（返回客户端字段，不含 indexVersion）：
 * - 只认当前注册表内的 sourceId；撤权/伪造/未知来源直接丢弃；
 * - title/href/sourceType 由注册表重建，忽略存储里可能被篡改的值；
 * - 旧引用没有 sourceType 时由注册表派发（历史帮助引用仍为 user_help）；
 * - 旧消息无字段/空值/坏 JSON → 空数组（向后兼容）。
 */
export function parseStoredCitations(
  value: unknown,
  resolveSource: (sourceId: string) => {
    sourceId: string;
    title: string;
    href: string;
    sourceType?: KnowledgeSourceType;
  } | null = authorizedSource,
): CitationSource[] {
  if (!Array.isArray(value)) return [];
  const out: CitationSource[] = [];
  const seen = new Set<number>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const number = citationMarkerNumber(String(row.marker ?? ""));
    if (number === null || seen.has(number)) continue;
    const source = resolveSource(String(row.sourceId ?? ""));
    if (!source) continue;
    const section = cleanText(row.section, 200);
    const excerpt = cleanText(row.excerpt, 2000);
    const indexVersion = cleanText(row.indexVersion, 200);
    if (!section || !excerpt || !indexVersion) continue;
    seen.add(number);
    out.push({
      marker: `S${number}`,
      title: source.title,
      section,
      excerpt,
      href: source.href,
      sourceId: source.sourceId,
      // 历史记录没有 sourceType：旧数据按 user_help 兼容，新数据由注册表派发。
      sourceType: source.sourceType ?? "user_help",
    });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}
