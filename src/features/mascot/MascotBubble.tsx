"use client";

/**
 * 小乐气泡：两种形态共用一套视觉。
 * - hint：鼠标悬停时的轻提示，不接管指针（pointer-events:none）
 * - react：点击后的可爱反馈。「聊两句」进对话；
 *   右上角裸 × 只收起气泡（桌宠留在原地）；「收起」按钮收起桌宠（出唤回胶囊）。
 * 2026-12-02 站长口径：× 与「收起」作用互换，其余不变。
 * 气泡挂在桌宠容器里、但不是可点击本体的一部分，避免 role=button 嵌套按钮。
 */
interface MascotBubbleProps {
  text: string;
  kind: "hint" | "react";
  chatCta: string;
  closeCta: string;
  bubbleCloseLabel: string;
  petCloseLabel: string;
  onChat?: () => void;
  onCollapse: () => void;
  onClose: () => void;
}

export default function MascotBubble({
  text,
  kind,
  chatCta,
  closeCta,
  bubbleCloseLabel,
  petCloseLabel,
  onChat,
  onCollapse,
  onClose,
}: MascotBubbleProps) {
  return (
    <div className={kind === "hint" ? "lm-mascot__bubble lm-mascot__bubble--hint" : "lm-mascot__bubble lm-mascot__bubble--react"}>
      {kind === "react" ? (
        <button type="button" className="lm-mascot__bubbleclose" aria-label={bubbleCloseLabel} onClick={onCollapse}>
          ×
        </button>
      ) : null}
      <p className="lm-mascot__bubbletext" role="status" aria-live="polite">
        {text}
      </p>
      {kind === "react" ? (
        <div className="lm-mascot__bubbleactions">
          {onChat && (
            <button type="button" className="lm-mascot__bubblebtn lm-mascot__bubblebtn--primary" onClick={onChat}>
              {chatCta}
            </button>
          )}
          <button
            type="button"
            className="lm-mascot__bubblebtn"
            aria-label={petCloseLabel}
            onClick={onClose}
          >
            {closeCta}
          </button>
        </div>
      ) : null}
    </div>
  );
}
