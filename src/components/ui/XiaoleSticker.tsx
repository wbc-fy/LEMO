"use client";

import { useState } from "react";

import { stickerByToken, stickerToken, type Sticker } from "@lemo/mascot/stickers";
export { stickerToken, xiaoleStickers } from "@lemo/mascot/stickers";

const ornaments = {
  star: "M0 -12 Q2 -2 10 0 Q2 2 0 12 Q-2 2 -10 0 Q-2 -2 0 -12Z",
  heart: "M0 9 C-20 -3 -6 -14 0 -6 C6 -14 20 -3 0 9Z",
  blue: "M0 -11 Q-14 5 0 9 Q14 5 0 -11Z",
  pop: "M-9 -2 L0 -11 L-1 -3 L9 -4 L-3 11 L-1 2Z",
};

export function XiaoleSticker({ item, solo = false }: { item: Sticker; solo?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [caption, pose, tone] = item;
  if (failed) return stickerToken(item);
  const tilt = tone === "blue" ? 4 : -4;
  const size = caption.length === 4 ? 33 : 42;
  const edge = caption.length * size / 2 + 17;
  return (
    <span className="lm-sticker" data-solo={solo || undefined} data-tone={tone} role="img" aria-label={"小乐·" + caption}>
      <img alt="" src={`/mascot/${pose}.webp`} data-pose={pose} loading="lazy" draggable={false} onError={() => setFailed(true)} />
      <svg aria-hidden="true" viewBox="0 0 200 200" focusable="false">
        <g transform={`rotate(${tilt} 100 161)`}>
          <path d={ornaments[tone]} transform={`translate(${100 - edge} 167) rotate(-16) scale(.8)`} />
          <path d={ornaments[tone]} transform={`translate(${100 + edge} 151) rotate(16)`} />
          <text x="100" y="176" fontSize={size} textAnchor="middle">{caption}</text>
        </g>
      </svg>
    </span>
  );
}

/** 消息正文不解析 HTML、链接或任意图片地址。未知、手改和截断的标记保留原文。 */
export function StickerText({ text }: { text: string }) {
  if (!text.includes("[小乐·")) return text;
  const single = stickerByToken(text);
  if (single) return <XiaoleSticker key={text} item={single} solo />;
  return text.split(/(\[小乐·[^\[\]\r\n]{1,12}\])/g).map((part, index) => {
    const item = stickerByToken(part);
    return item ? <XiaoleSticker key={index + part} item={item} /> : part;
  });
}
