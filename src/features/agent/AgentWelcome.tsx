"use client";

import Link from "next/link";
import { useAgentStore } from "./agentStore";

const QUICK = [
  "18米的机体，1/144比例有多高？",
  "10ml 漆喷笔 1:2 稀释，要加多少稀释剂？",
  "#f49ac1 的 RGB 和 HSL 是多少？",
];

export default function AgentWelcome() {
  const send = useAgentStore((s) => s.send);
  return (
    <div className="lm-agent__welcome">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lm-agent__welcomeimg" src="/mascot/welcome.webp" alt="小乐与模型工具插画" />
      <p className="lm-agent__welcometext">
        你好！今天准备做什么模型？有拼装、涂装或者改件方面的问题，都可以问我。
      </p>
      <div className="lm-agent__quick">
        {QUICK.map((q) => (
          <button key={q} type="button" className="lm-chip" onClick={() => void send(q)}>
            {q}
          </button>
        ))}
        <Link className="lm-chip" href="/tools">
          打开工具箱
        </Link>
      </div>
    </div>
  );
}