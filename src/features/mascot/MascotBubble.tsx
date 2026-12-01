"use client";

/**
 * 小乐气泡：两种形态共用一套视觉。
 * - hint：鼠标悬停时的轻提示，不接管指针（pointer-events:none）
 * - react：点击后的可爱反馈，带「聊两句 / 收起」两个 44px 热区动作
 * 气泡挂在桌宠容器里、但不是可点击本体的一部分，避免 role=button 嵌套按钮。
 */
interface MascotBubbleProps {
  text: string;
  kind: "hint" | "react";
  chatCta: string;
  closeCta: string;
  onChat: () => void;
  onClose: () => void;
}

export default function MascotBubble({ text, kind, chatCta, closeCta, onChat, onClose }: MascotBubbleProps) {
  return (
    <div className={kind === "hint" ? "lm-mascot__bubble lm-mascot__bubble--hint" : "lm-mascot__bubble"}>
      <p className="lm-mascot__bubbletext" role="status" aria-live={kind === "react" ? "polite" : "off"}>
        {text}
      </p>
      {kind === "react" ? (
        <div className="lm-mascot__bubbleactions">
          <button type="button" className="lm-mascot__bubblebtn lm-mascot__bubblebtn--primary" onClick={onChat}>
            {chatCta}
          </button>
          <button type="button" className="lm-mascot__bubblebtn" onClick={onClose}>
            {closeCta}
          </button>
        </div>
      ) : null}
    </div>
  );
}
