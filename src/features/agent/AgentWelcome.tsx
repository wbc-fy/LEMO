"use client";

/** 空态欢迎：插画 + 一句话 + 三个一键问题 + 工具箱入口。 */
import Link from "next/link";
import { IconChevronRight, IconWrench } from "@/components/ui/Icons";
import { useAgentStore } from "./agentStore";

const QUICK = [
  { label: "算比例", text: "18 米的机体，1/144 比例有多高？" },
  { label: "算稀释", text: "10ml 漆、喷笔 1:2 稀释，要加多少稀释剂？" },
  { label: "查颜色", text: "#f49ac1 的 RGB 和 HSL 是多少？" },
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
          ? "对话通道还在准备中，工具箱可以先玩。"
          : authed
            ? "拼装、涂装、改件都可以问我。也可以先点一个常见问题试试。"
            : "登录后就可以问我拼装、涂装和改件的问题；工具箱不用登录。"}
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
      <Link className="lm-agentwelcome__tools" href="/tools">
        <IconWrench size={17} strokeWidth={1.8} />
        打开工具箱
        <span className="lm-agentwelcome__toolshint">比例 / 稀释 / 颜色，离线也能用</span>
      </Link>
    </section>
  );
}
