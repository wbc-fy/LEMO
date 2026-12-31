/**
 * 引用元数据的**可共享类型与客户端形状校验**（P2-E）。
 *
 * 注意：这里不做授权判断（客户端没有 20 篇注册表，也不应该把注册表打进首屏 bundle）。
 * 服务端在 SSE 输出与历史读取时负责授权/重建标题与链接；客户端只做形状与安全 href 兜底。
 */

import { reviewPlatform,isCommentHref,isSiteKitHref } from "./review-links";

export type CitationSource = {
  reviewLinks?: string[];
  thumbnail?: string;
  /** 服务端生成的编号，形如 "S1"（正文里展示为 [S1]） */
  marker: string;
  /** 公开文档标题（服务端按授权清单重建） */
  title: string;
  /** 证据所在章节 */
  section: string;
  /** 实际注入模型的摘录 */
  excerpt: string;
  /** 可信站内来源链接（当前统一 /help） */
  href: string;
  /** 服务端核验的文档标识，例如 docs/help/publish-note.md */
  sourceId: string;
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

/** 只允许真实存在（或未来真实新增）的站内 /help 链接；拒绝协议、外部域与 javascript。 */
export function isSafeHelpHref(href: string): boolean {
  const value = (href ?? "").trim();
  return value === "/help" || /^\/help#[A-Za-z0-9_-]{1,40}$/.test(value);
}

export function cleanCitationText(value: unknown, max: number): string {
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
    const sourceId = cleanCitationText(row.sourceId, 200);
    const scoped = sourceId.startsWith("kits/kit:");
    if (scoped && !isSiteKitHref(href, sourceId.slice(5))) continue;
    if (!scoped && !isSafeHelpHref(href) && !/^\/(?:kits|mod-parts)(?:\/[a-z0-9]{15})?$/.test(href)) continue;
    const title = cleanCitationText(row.title, 120);
    const section = cleanCitationText(row.section, 200);
    const excerpt = cleanCitationText(row.excerpt, 2000);
    if (!title || !section || !excerpt || !sourceId) continue;
    seen.add(number);
    const thumbnail = typeof row.thumbnail === "string" &&
      /^kits\/[a-z0-9]{15}$/.test(sourceId) && href === "/" + sourceId &&
      row.thumbnail.startsWith("/api/kit-covers/" + sourceId.slice(5) + "-") &&
      /^\/api\/kit-covers\/[a-z0-9]{15}-[a-f0-9]{20}-thumb\.webp$/.test(row.thumbnail)
      ? row.thumbnail : undefined;
    const reviewLinks = Array.isArray(row.reviewLinks) && (scoped || (/^kits\/[a-z0-9]{15}$/.test(sourceId) && href === "/" + sourceId))
      ? row.reviewLinks.slice(0,4).filter((u):u is string => typeof u === "string" && u.length <= 180 && ((!scoped && !!reviewPlatform(u))||isCommentHref(u,sourceId.slice(5))))
      : [];
    out.push({ ...(reviewLinks.length ? {reviewLinks} : {}), marker: `S${number}`, title, section, excerpt, href, sourceId, ...(thumbnail ? { thumbnail } : {}) });
    if (out.length >= MAX_CITATIONS) break;
  }
  return out;
}
