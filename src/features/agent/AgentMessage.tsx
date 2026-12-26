"use client";

/** 对话消息：用户=右侧主色气泡；小乐=头像 + 白底气泡 + 模型资料 + 引用来源 + 复制/重新生成。 */
import { useState } from "react";
import { copyText } from "@/lib/utils";
import { StickerText } from "@/components/ui/XiaoleSticker";
import AgentCitations, { citationDomId } from "./AgentCitations";
import Link from "next/link";
import CitationText from "./CitationText";
import { useAgentStore, type UiMessage } from "./agentStore";

export default function AgentMessage({ msg, canRegenerate }: { msg: UiMessage; canRegenerate?: boolean }) {
  const regenerate = useAgentStore((s) => s.regenerate);
  const streaming = useAgentStore((s) => s.streaming);
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [activeMarker, setActiveMarker] = useState<string | null>(null);

  if (msg.role === "user") {
    return (
      <div className="lm-agentmsg lm-agentmsg--user">
        <p className="lm-agentmsg__bubble lm-agentmsg__bubble--user"><StickerText text={msg.content} /></p>
      </div>
    );
  }

  const isStreaming = msg.status === "streaming";
  const empty = !msg.content;
  const pick = msg.citations.find(c=>c.section==="小乐推荐" && /^\/kits\/[a-z0-9]{15}$/.test(c.href));
  // 只构造固定站点的图片搜索，绝不把回答里的 URL 变成跳转目标。
  const imageQuery = !pick && msg.status === "done"
    ? /^站外推荐｜([^\r\n]{2,960})(?:\n|$)/.exec(msg.content)?.[1]?.trim()
    : undefined;
  const failed = msg.status === "error";
  const aborted = msg.status === "aborted";
  const citationMarkers = new Set(msg.citations.map((citation) => citation.marker));

  const revealCitation = (marker: string) => {
    setSourcesOpen(true);
    setActiveMarker(marker);
    /* 展开发生在下一帧；滚动/聚焦放到 setTimeout，保证 DOM 已挂载。 */
    window.setTimeout(() => {
      const el = document.getElementById(citationDomId(msg.id, marker));
      if (!el) return;
      el.scrollIntoView({ block: "nearest" });
      el.focus({ preventScroll: true });
    }, 0);
  };

  return (
    <div className="lm-agentmsg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agentmsg__avatar" src="/mascot/avatar.webp" alt="" />
      <div className="lm-agentmsg__body">
        <div className="lm-agentmsg__bubble">
          {msg.content ? (
            <CitationText text={msg.content} markers={citationMarkers} onMarkerClick={revealCitation} />
          ) : null}
          {isStreaming && !msg.content ? (
            <span className="lm-agentmsg__typing" role="status" aria-label="小乐正在思考">
              <i />
              <i />
              <i />
            </span>
          ) : null}
          {isStreaming && msg.content ? <span className="lm-agentmsg__caret" aria-hidden /> : null}
          {aborted ? <p className="lm-agentmsg__note">已停止生成</p> : null}
          {failed ? <p className="lm-agentmsg__note">{empty ? "这次没答上来，点「重新生成」再试一次。" : "回答中断了，可以重新生成。"}</p> : null}
          {!isStreaming && !failed && !aborted && empty ? <p className="lm-agentmsg__note">这次没有回答，再试一次？</p> : null}
        </div>
        {!isStreaming && pick ? (
          <Link className="lm-agentpick" href={pick.href} prefetch={false}>
            {pick.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="lm-agentpick__cover" src={pick.thumbnail} width={84} height={84} alt="" loading="lazy"
                onError={event => { event.currentTarget.hidden = true; }} />
            ) : null}
            <span className="lm-agentpick__body">
            <span className="lm-agentpick__tag">小乐推荐</span>
            <b>{pick.title}</b>
            <span className="lm-agentpick__detail">{pick.excerpt.replace(pick.title,"").replace(/ · +· /g," · ")}</span>
            <span className="lm-agentpick__open">查看这款模型 →</span>
            </span>
          </Link>
        ) : null}
        {imageQuery ? (
          <a className="lm-agentpick" target="_blank" rel="noopener noreferrer nofollow"
            href={"https://www.bing.com/images/search?q=" + encodeURIComponent(imageQuery)}>
            <span className="lm-agentpick__body">
              <span className="lm-agentpick__open">查看这款模型的图片 →</span>
              <span className="lm-agentpick__detail">必应图片搜索 · 请核对版本</span>
            </span>
          </a>
        ) : null}
        {!isStreaming && msg.citations.length > 0 ? (
          <AgentCitations
            baseId={msg.id}
            citations={msg.citations}
            open={sourcesOpen}
            activeMarker={activeMarker}
            onToggle={() => {
              if (sourcesOpen) setActiveMarker(null);
              setSourcesOpen(!sourcesOpen);
            }}
          />
        ) : null}
        {!isStreaming && (!empty || failed) ? (
          <div className="lm-agentmsg__actions">
            {msg.content ? (
              <button
                type="button"
                className="lm-agentmsg__action"
                onClick={() => {
                  void copyText(msg.content).then((ok) => {
                    if (ok) {
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    }
                  });
                }}
              >
                {copied ? "已复制" : "复制"}
              </button>
            ) : null}
            {canRegenerate ? (
              <button type="button" className="lm-agentmsg__action" disabled={streaming} onClick={() => void regenerate()}>
                重新生成
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
