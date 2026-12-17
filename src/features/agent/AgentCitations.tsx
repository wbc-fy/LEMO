"use client";

/**
 * 回答依据（P2-E）：默认只露出一行入口；展开后展示服务端核验过的来源。
 *
 * 视觉跟全站一致：白卡 / 12px 圆角 / 细边框 / 红色主操作；移动端触控目标 ≥ 44px。
 * 不展示分数、embedding、索引哈希或任何调试字段。
 * 帮助入口用普通 <a>：不触发 Next 预取，满足"不新增首屏请求"。
 */
import Link from "next/link";
import { reviewPlatform, isCommentHref } from "@/lib/knowledge/review-links";
import { cn } from "@/lib/utils";
import { type CitationSource } from "@/lib/knowledge/citation-types";

export function citationDomId(base: string, marker: string): string {
  const safeBase = (base || "msg").replace(/[^a-zA-Z0-9_-]/g, "");
  return `lm-cite-${safeBase}-${marker}`;
}

export default function AgentCitations({
  baseId,
  citations,
  open,
  activeMarker,
  onToggle,
}: {
  baseId: string;
  citations: CitationSource[];
  open: boolean;
  activeMarker: string | null;
  onToggle: () => void;
}) {
  if (citations.length === 0) return null;
  return (
    <div className="lm-agentcites">
      <button
        type="button"
        className="lm-agentcites__toggle"
        aria-expanded={open}
        aria-controls={`${citationDomId(baseId, "list")}`}
        onClick={onToggle}
      >
        <span className="lm-agentcites__label">回答依据</span>
        <span className="lm-agentcites__count">{citations.length} 条</span>
        <span className={cn("lm-agentcites__chevron", open && "lm-agentcites__chevron--open")} aria-hidden>
          ⌄
        </span>
      </button>
      {open ? (
        <ul className="lm-agentcites__list" id={citationDomId(baseId, "list")}>
          {citations.map((citation) => (
            <li
              key={citation.marker}
              id={citationDomId(baseId, citation.marker)}
              tabIndex={-1}
              className={cn(
                "lm-agentcites__item",
                activeMarker === citation.marker && "lm-agentcites__item--active",
              )}
            >
              <div className="lm-agentcites__head">
                <span className="lm-agentcites__marker">[{citation.marker}]</span>
                <b className="lm-agentcites__title">{citation.title}</b>
              </div>
              <p className="lm-agentcites__section">{citation.section}</p>
              <p className="lm-agentcites__excerpt">{citation.excerpt}</p>
              {citation.href.startsWith("/kits") ? (
                <Link className="lm-agentcites__link" prefetch={false} href={citation.href}>查看模型资料</Link>
              ) : <a
                className="lm-agentcites__link"
                href={citation.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {citation.href.startsWith("/mod-parts") ? "查看改件" : "打开帮助页面"}
              </a>}
              {citation.reviewLinks?.map((url,i)=> isCommentHref(url,citation.sourceId.slice(5)) ? (
                <div key={i}>
                  <Link className="lm-agentcites__link" href={url} prefetch={false}>查看站内评论 {i+1}</Link>
                </div>
              ) : reviewPlatform(url) ? (
                <div key={i}>
                  <a className="lm-agentcites__link" href={url} target="_blank" rel="noopener noreferrer nofollow">
                    {reviewPlatform(url)} · 查看原帖或视频 {i+1}（站外）
                  </a>
                </div>
              ) : null)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
