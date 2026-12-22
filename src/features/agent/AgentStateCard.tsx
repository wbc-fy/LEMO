"use client";

/** 养成状态卡：当前表情 + 亲密度等级 + 进度（账号同步）。侧栏版 / 移动端紧凑版共用。 */
import { replyExpression } from "@/lib/agent/kaomoji";
import { useAgentStore } from "./agentStore";
import { useMascotStore } from "@/features/mascot/mascotStore";

export default function AgentStateCard({ variant = "sidebar" }: { variant?: "sidebar" | "inline" }) {
  const state = useAgentStore((s) => s.state);
  const streaming = useAgentStore((s) => s.streaming);
  const liveMood = useMascotStore((s) => s.mood);
  // 流式正文不逐字分析。仅在本次成功回复的反馈窗口查看末尾表情。
  const expression = useAgentStore((s) => {
    if (liveMood !== "answer" || s.streaming) return undefined;
    const last = s.messages.at(-1);
    return last?.role === "assistant" && last.status === "done" ? replyExpression(last.content) : undefined;
  });
  const mood = streaming ? "thinking" : expression ?? (liveMood !== "idle" ? liveMood : state?.mood || "idle");
  const level = state?.level ?? 1;
  const name = state?.name ?? "初识";
  const into = state?.into ?? 0;
  const per = state?.per ?? 100;
  const progress = state?.progress ?? 0;
  const count = state?.chatCount ?? 0;

  return (
    <div className={variant === "inline" ? "lm-agentstate lm-agentstate--inline" : "lm-agentstate"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agentstate__img" src={`/mascot/${mood}.webp`} alt="" />
      <div className="lm-agentstate__body">
        <div className="lm-agentstate__row">
          <span className="lm-agentstate__lv">Lv.{level}</span>
          <span className="lm-agentstate__name">{name}</span>
          <span className="lm-agentstate__count">对话 {count} 次</span>
        </div>
        <div
          className="lm-agentstate__bar"
          role="progressbar"
          aria-label="亲密度进度"
          aria-valuenow={into}
          aria-valuemin={0}
          aria-valuemax={per}
        >
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <p className="lm-agentstate__meta">亲密度 {into}/{per}</p>
      </div>
    </div>
  );
}
