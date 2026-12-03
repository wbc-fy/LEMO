"use client";

/** 涂料稀释计算器：漆量 × 稀释份数。共享 lib/tools/paint 唯一实现。 */
import { useState } from "react";
import { calculatePaintRatio } from "@/lib/tools/paint";

const PRESETS = [
  { label: "刷涂 1:0.5", parts: 0.5 },
  { label: "刷涂 1:1", parts: 1 },
  { label: "喷笔 1:2", parts: 2 },
  { label: "喷笔 1:2.5", parts: 2.5 },
] as const;

export default function PaintRatioCalculator() {
  const [paint, setPaint] = useState("10");
  const [parts, setParts] = useState("1");

  const paintNum = Number(paint);
  const partsNum = Number(parts);
  const result =
    paint.trim() !== "" && Number.isFinite(paintNum) && paintNum > 0 &&
    parts.trim() !== "" && Number.isFinite(partsNum) && partsNum >= 0 && partsNum <= 10
      ? calculatePaintRatio({ paintMl: paintNum, thinnerParts: partsNum })
      : null;

  return (
    <section className="lm-tool-card" id="tool-paint" tabIndex={-1} aria-labelledby="tool-paint-title">
      <h3 className="lm-tool-card__title" id="tool-paint-title">涂料稀释计算</h3>
      <p className="lm-tool-card__hint">每 1 份漆加几份稀释剂；以所用漆说明书为准。</p>
      <label className="lm-tool-card__label" htmlFor="tool-paint-ml">漆量（ml）</label>
      <input
        id="tool-paint-ml"
        className="lm-input"
        inputMode="decimal"
        value={paint}
        onChange={(e) => setPaint(e.target.value)}
      />
      <div className="lm-tool-card__chips" role="group" aria-label="常用稀释比">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={parts === String(p.parts)}
            className={parts === String(p.parts) ? "lm-chip lm-chip--active" : "lm-chip"}
            onClick={() => setParts(String(p.parts))}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label className="lm-tool-card__label" htmlFor="tool-paint-parts">稀释份数（0–10）</label>
      <input
        id="tool-paint-parts"
        className="lm-input"
        inputMode="decimal"
        value={parts}
        onChange={(e) => setParts(e.target.value)}
      />
      {result ? (
        <p className="lm-tool-card__result">
          稀释剂 <strong>{round1(result.thinnerMl)} ml</strong> · 混合后 <strong>{round1(result.totalMl)} ml</strong>
        </p>
      ) : (
        <p className="lm-tool-card__result lm-tool-card__result--empty">填正数后出结果</p>
      )}
    </section>
  );
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}