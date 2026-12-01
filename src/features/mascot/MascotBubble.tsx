"use client";

/**
 * 小乐气泡：两种形态共用一套视觉。
 * - hint：鼠标悬停时的轻提示，不接管指针（pointer-events:none）
 * - react：点击后的可爱反馈，带「聊两句」主 CTA + 气泡右下角圆形 ×（收起）
 * 气泡挂在桌宠容器里、但不是可点击本体的一部分，避免 role=button 嵌套按钮。
 */
interface MascotBubbleProps {
  text: string;
  kind: "hint" | "react";
  chatCta: string;
  closeLabel: string;
  onChat: () => void;
  onClose: () => void;
}

export default function MascotBubble({ text, kind, chatCta, closeLabel, onChat, onClose }: MascotBubbleProps) {
  return (
    <div className={kind === "hint" ? "lm-mascot__bubble lm-mascot__bubble--hint" : "lm-mascot__bubble lm-mascot__bubble--react"}>
      <p className="lm-mascot__bubbletext" role="status" aria-live={kind === "react" ? "polite" : "off"}>
        {text}
      </p>
      {kind === "react" ? (
        <>
          <div className="lm-mascot__bubbleactions">
            <button type="button" className="lm-mascot__bubblebtn lm-mascot__bubblebtn--primary" onClick={onChat}>
              {chatCta}
            </button>
          </div>
          <button type="button" className="lm-mascot__bubbleclose" aria-label={closeLabel} onClick={onClose}>
            ×
          </button>
        </>
      ) : null}
    </div>
  );
}
