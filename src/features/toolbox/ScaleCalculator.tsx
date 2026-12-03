"use client";

/** 比例计算器：真实尺寸 mm ÷ 比例 = 模型尺寸。共享 lib/tools/scale 唯一实现。 */
import { useState } from "react";
import { calculateScale } from "@/lib/tools/scale";

const SCALES = [144, 100, 72, 48, 35] as const;

export default function ScaleCalculator() {
  const [real, setReal] = useState("18000");
  const [scale, setScale] = useState<number>(144);
  const [custom, setCustom] = useState("");

  const realNum = Number(real);
  const denom = custom !== "" ? Number(custom) : scale;
  const result =
    real.trim() !== "" && Number.isFinite(realNum) && realNum > 0 && Number.isFinite(denom) && denom > 0
      ? calculateScale({ realLengthMm: realNum, scale: denom })
      : null;

  return (
    <section className="lm-tool-card" id="tool-scale" tabIndex={-1} aria-labelledby="tool-scale-title">
      <h3 className="lm-tool-card__title" id="tool-scale-title">比例计算器</h3>
      <p className="lm-tool-card__hint">输入真实高度/长度（毫米），换算模型尺寸。</p>
      <label className="lm-tool-card__label" htmlFor="tool-scale-real">真实尺寸（mm）</label>
      <input
        id="tool-scale-real"
        className="lm-input"
        inputMode="decimal"
        value={real}
        onChange={(e) => setReal(e.target.value)}
        placeholder="如 18000 = 18 米"
      />
      <div className="lm-tool-card__chips" role="group" aria-label="常用比例">
        {SCALES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={custom === "" && scale === s}
            className={custom === "" && scale === s ? "lm-chip lm-chip--active" : "lm-chip"}
            onClick={() => {
              setScale(s);
              setCustom("");
            }}
          >
            1/{s}
          </button>
        ))}
      </div>
      <label className="lm-tool-card__label" htmlFor="tool-scale-custom">自定义比例分母（可选）</label>
      <input
        id="tool-scale-custom"
        className="lm-input"
        inputMode="decimal"
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        placeholder="如 60"
      />
      {result ? (
        <p className="lm-tool-card__result">
          模型约 <strong>{formatMm(result.modelLengthMm)}</strong>
          <span className="lm-tool-card__formula">{real} ÷ {denom}</span>
        </p>
      ) : (
        <p className="lm-tool-card__result lm-tool-card__result--empty">填正数后出结果</p>
      )}
    </section>
  );
}

function formatMm(mm: number): string {
  const rounded = Math.round(mm * 10) / 10;
  if (rounded >= 1000) return `${Math.round(rounded / 10) / 100} m`;
  if (rounded >= 100) return `${rounded} mm（${Math.round(rounded) / 10} cm）`;
  return `${rounded} mm`;
}