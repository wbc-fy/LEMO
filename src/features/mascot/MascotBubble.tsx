"use client";

/** 桌宠气泡：欢迎语 / 悬停提示 / 状态旁白，纯展示不挡拖拽 */
export default function MascotBubble({ text }: { text: string }) {
  return (
    <div className="lm-mascot__bubble" role="status">
      {text}
    </div>
  );
}