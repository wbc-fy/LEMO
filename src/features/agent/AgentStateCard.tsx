"use client";

/** 养成状态卡：当前表情素材 + 亲密度等级 + 进度条（账号同步）。 */
import { useAgentStore } from "./agentStore";
import { useMascotStore } from "@/features/mascot/mascotStore";

export default function AgentStateCard() {
  const state = useAgentStore((s) => s.state);
  const streaming = useAgentStore((s) => s.streaming);
  const liveMood = useMascotStore((s) => s.mood);
  const mood = streaming ? "thinking" : liveMood || state?.mood || "idle";
  const level = state?.level ?? 1;
  const name = state?.name ?? "初识";
  const into = state?.into ?? 0;
  const per = state?.per ?? 100;
  const progress = state?.progress ?? 0;

  return (
    <div className="lm-agent__statecard">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agent__stateimg" src={`/mascot/${mood}.webp`} alt="" />
      <div className="lm-agent__stateinfo">
        <p className="lm-agent__statename">
          Lv.{level} {name}
        </p>
        <div className="lm-agent__statebar" role="progressbar" aria-valuenow={into} aria-valuemin={0} aria-valuemax={per}>
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <p className="lm-agent__statemeta">
          亲密度 {into}/{per} · 对话 {state?.chatCount ?? 0} 次
        </p>
      </div>
    </div>
  );
}