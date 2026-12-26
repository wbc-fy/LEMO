"use client";

/** 从站内选型、同款对比和拼装问题开始对话。 */
import { IconChevronRight } from "@/components/ui/Icons";
import { useAgentStore } from "./agentStore";

const QUICK = [
  { label: "第一盒模型", text: "我是新手，推荐一款 HG 吧" },
  { label: "同款对比", text: "自由高达 HG 和 RG 怎么选？" },
  { label: "拼装技巧", text: "第一次素组，怎么修水口？" },
];

export default function AgentWelcome({ authed = true, disabled = false }: { authed?: boolean; disabled?: boolean }) {
  const send = useAgentStore((s) => s.send);
  const locked = !authed || disabled;
  return (
    <section className="lm-agentwelcome">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agentwelcome__art" src="/mascot/welcome.webp" alt="小乐和模型工具" />
      <h1 className="lm-agentwelcome__title">嗨，我是小乐</h1>
      <p className="lm-agentwelcome__copy">
        {disabled
          ? "对话暂未开放，请稍后再来。"
          : authed
            ? "告诉我喜欢的机体和拼装经验，我帮你从站内挑一款。"
            : "登录后，我可以帮你挑模型、比版本，也能一起聊拼装。"}
      </p>
      <div className="lm-agentwelcome__quick">
        {QUICK.map((q) => (
          <button
            key={q.label}
            type="button"
            className="lm-agentwelcome__q"
            disabled={locked}
            onClick={() => void send(q.text)}
          >
            <span className="lm-agentwelcome__qlabel">{q.label}</span>
            <span className="lm-agentwelcome__qtext">{q.text}</span>
            <IconChevronRight size={15} strokeWidth={2} className="lm-agentwelcome__qarrow" />
          </button>
        ))}
      </div>
    </section>
  );
}
