"use client";

/** 工具结果卡片：计算类工具渲染结构化结果，而非只给文字。 */
import type { ToolCard } from "./agentStore";

const TITLES: Record<string, string> = {
  calculate_scale: "比例换算",
  calculate_paint_ratio: "稀释计算",
  convert_color: "颜色转换",
};

export default function AgentToolCard({ card }: { card: ToolCard }) {
  const title = TITLES[card.name] ?? card.name;
  const r = card.result as Record<string, unknown> | null;
  const failed = Boolean(r && "error" in r);
  return (
    <div className={failed ? "lm-agenttool lm-agenttool--error" : "lm-agenttool"}>
      <div className="lm-agenttool__head">
        <span className="lm-agenttool__title">{title}</span>
        <span className="lm-agenttool__state">{card.result === null ? "执行中…" : failed ? "参数有误" : "已完成"}</span>
      </div>
      {failed ? (
        <p className="lm-agenttool__note">{String(r && "error" in r ? r.error : "参数有误")}</p>
      ) : card.name === "calculate_scale" && r ? (
        <>
          <p className="lm-agenttool__value">
            {fmt(Number(r.modelLengthMm))}
            <span className="lm-agenttool__unit">mm</span>
          </p>
          <p className="lm-agenttool__note">约 {Math.round(Number(r.modelLengthMm)) / 10} 厘米</p>
        </>
      ) : card.name === "calculate_paint_ratio" && r ? (
        <>
          <p className="lm-agenttool__value">
            稀释剂 {fmt(Number(r.thinnerMl))}
            <span className="lm-agenttool__unit">ml</span>
          </p>
          <p className="lm-agenttool__note">混合后总量 {fmt(Number(r.totalMl))} ml</p>
        </>
      ) : card.name === "convert_color" && r ? (
        <>
          <p className="lm-agenttool__value lm-agenttool__value--color">
            <span className="lm-agenttool__swatch" style={{ background: String(r.hex) }} aria-hidden />
            {String(r.hex)}
          </p>
          <p className="lm-agenttool__note">
            RGB {JSON.stringify(r.rgb)} · HSL {JSON.stringify(r.hsl)}
          </p>
        </>
      ) : card.result === null ? null : (
        <p className="lm-agenttool__note">{JSON.stringify(card.result)}</p>
      )}
    </div>
  );
}

function fmt(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : 0;
}
