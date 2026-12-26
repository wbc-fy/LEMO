"use client";

import { StickerText } from "@/components/ui/XiaoleSticker";

/**
 * 正文里的 [S1] 关联到同一条回答的来源卡片（P2-E）。
 *
 * 只把**这条消息 citations 里存在**的编号做成按钮；除站内表情外，其他方括号保持纯文本。
 * 不引入 Markdown 解析依赖，保持纯文本 + 可换行。
 */
export default function CitationText({
  text,
  markers,
  onMarkerClick,
}: {
  text: string;
  markers: Set<string>;
  onMarkerClick: (marker: string) => void;
}) {
  const parts = text.split(/(\[S(?:[1-9]\d?)\])/g);
  return (
    <p className="lm-agentmsg__text">
      {parts.map((part, index) => {
        const match = /^\[S([1-9]\d?)\]$/.exec(part);
        const marker = match ? `S${match[1]}` : "";
        if (marker && markers.has(marker)) {
          return (
            <button
              key={`${marker}-${index}`}
              type="button"
              className="lm-agentmsg__cite"
              aria-label={`查看来源 ${marker}`}
              onClick={() => onMarkerClick(marker)}
            >
              [{marker}]
            </button>
          );
        }
        return <StickerText key={index} text={part} />;
      })}
    </p>
  );
}
