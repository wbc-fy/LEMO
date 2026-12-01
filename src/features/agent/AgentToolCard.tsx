"use client";

/** 工具结果卡片：计算类工具渲染结构化结果，而非只给文字。 */
import type { ToolCard } from "./agentStore";

const TITLES: Record<string, string> = {
  calculate_scale: "比例换算结果",
  calculate_paint_ratio: "稀释计算结果",
  convert_color: "颜色转换结果",
};

export default function AgentToolCard({ card }: { card: ToolCard }) {
  const title = TITLES[card.name] ?? card.name;
  const r = card.result as Record<string, unknown> | null;
  return (
    <div className="lm-agent__card">
      <div className="lm-agent__cardhead">
        <span>{title}</span>
        <span>{card.result === null ? "执行中…" : r && "error" in r ? "参数有误" : "已完成"}</span>
      </div>
      {r && "error" in r ? (
        <p className="lm-agent__cardnote">{String(r.error)}</p>
      ) : card.name === "calculate_scale" && r ? (
        <>
          <p className="lm-agent__cardvalue">{fmt(Number(r.modelLengthMm))} mm</p>
          <p className="lm-agent__cardnote">换算后约 {Math.round(Number(r.modelLengthMm)) / 10} 厘米</p>
        </>
      ) : card.name === "calculate_paint_ratio" && r ? (
        <>
          <p className="lm-agent__cardvalue">稀释剂 {fmt(Number(r.thinnerMl))} ml</p>
          <p className="lm-agent__cardnote">混合后总量 {fmt(Number(r.totalMl))} ml</p>
        </>
      ) : card.name === "convert_color" && r ? (
        <>
          <p className="lm-agent__cardvalue">{String(r.hex)}</p>
          <p className="lm-agent__cardnote">
            RGB {JSON.stringify(r.rgb)} · HSL {JSON.stringify(r.hsl)}
          </p>
        </>
      ) : card.result === null ? null : (
        <p className="lm-agent__cardnote">{JSON.stringify(card.result)}</p>
      )}
    </div>
  );
}

function fmt(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : 0;
}