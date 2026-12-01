"use client";

/**
 * 小乐气泡：两种形态共用一套视觉。
 * - hint：鼠标悬停时的轻提示，不接管指针（pointer-events:none）
 * - react：点击后的可爱反馈。「聊两句」进对话；「收起」只关气泡、桌宠留在原地；
 *   右上角裸 × 是收起桌宠（出唤回胶囊），按站长口径内置进气泡、不再加圆圈。
 * 气泡挂在桌宠容器里、但不是可点击本体的一部分，避免 role=button 嵌套按钮。
 */
interface MascotBubbleProps {
  text: string;
  kind: "hint" | "react";
  chatCta: string;
  closeCta: string;
  closeLabel: string;
  onChat: () => void;
  onCollapse: () => void;
  onClose: () => void;
}

export default function MascotBubble({
  text,
  kind,
  chatCta,
  closeCta,
  closeLabel,
  onChat,
  onCollapse,
  onClose,
}: MascotBubbleProps) {
  return (
    <div className={kind === "hint" ? "lm-mascot__bubble lm-mascot__bubble--hint" : "lm-mascot__bubble lm-mascot__bubble--react"}>
      {kind === "react" ? (
        <button type="button" className="lm-mascot__bubbleclose" aria-label={closeLabel} onClick={onClose}>
          ×
        </button>
      ) : null}
      <p className="lm-mascot__bubbletext" role="status" aria-live={kind === "react" ? "polite" : "off"}>
        {text}
      </p>
      {kind === "react" ? (
        <div className="lm-mascot__bubbleactions">
          <button type="button" className="lm-mascot__bubblebtn lm-mascot__bubblebtn--primary" onClick={onChat}>
            {chatCta}
          </button>
          <button type="button" className="lm-mascot__bubblebtn" onClick={onCollapse}>
            {closeCta}
          </button>
        </div>
      ) : null}
    </div>
  );
}
