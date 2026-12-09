import "server-only";

import { MAX_CITATIONS, citationMarkerNumber, type CitationSource } from "./citation-types";
import type { EvidenceItemOut } from "./evidence";
import { authorizedSource } from "./sources";

/**
 * 服务端引用元数据（P2-E）：只从**最终实际注入模型**的证据生成，只保存可审计的最小字段。
 *
 * 信任边界：
 * - title / href / sourceId 一律由 20 篇授权注册表重建，不采用模型输出或检索响应里的 source_url；
 * - 写入时保存 sourceId；读取时重新查注册表——文档撤权后历史引用自动消失，不能绕过新授权；
 * - excerpt/section 是实际注入给模型的字段，不含分数、embedding、索引哈希或调试数据。
 */

function cleanText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * 从证据与最终注入编号生成引用列表。
 * `injectedMarkers` 必须来自 `buildAnswerContext().evidenceMarkers`（预算裁剪后的最终集合）。
 */
export function buildCitations(
  items: EvidenceItemOut[],
  injectedMarkers: string[],
  indexVersion: string,
): CitationSource[] {
  const version = cleanText(indexVersion, 200);
  if (!version) return [];
  const allowed = new Set(
    injectedMarkers.map((marker) => citationMarkerNumber(marker)).filter((n): n is number => n !== null),
  );
  const out: CitationSource[] = [];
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
      indexVersion: version,
    });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}

/**
 * 历史读取时的**二次授权校验**：
 * - 只认当前注册表内的 sourceId；撤权/伪造/未知来源直接丢弃；
 * - title/href 由注册表重建，忽略客户端可能写入的伪造值；
 * - 旧消息无字段/空值/坏 JSON → 空数组（向后兼容）。
 */
export function parseStoredCitations(value: unknown): CitationSource[] {
  if (!Array.isArray(value)) return [];
  const out: CitationSource[] = [];
  const seen = new Set<number>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const number = citationMarkerNumber(String(row.marker ?? ""));
    if (number === null || seen.has(number)) continue;
    const source = authorizedSource(String(row.sourceId ?? ""));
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
      indexVersion,
    });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}
