"use client";

/** 颜色转换：hex ↔ rgb ↔ hsl 数学换算。共享 lib/tools/color 唯一实现。 */
import { useState } from "react";
import { convertColor, hexToRgb, hslToRgb, rgbToHex } from "@/lib/tools/color";

export default function ColorConverter() {
  const [hex, setHex] = useState("#f49ac1");
  const parsed = /^#?[0-9a-fA-F]{6}$/.test(hex.trim()) ? convertColor({ hex: hex.trim() }) : null;

  return (
    <section className="lm-tool-card" id="tool-color" tabIndex={-1} aria-labelledby="tool-color-title">
      <h3 className="lm-tool-card__title" id="tool-color-title">颜色转换</h3>
      <p className="lm-tool-card__hint">数字颜色空间换算；上漆效果受底漆与光照影响。</p>
      <label className="lm-tool-card__label" htmlFor="tool-color-hex">HEX</label>
      <div className="lm-tool-card__colorrow">
        <input
          id="tool-color-hex"
          className="lm-input"
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          placeholder="#rrggbb"
          maxLength={7}
        />
        <span
          className="lm-tool-card__swatch"
          style={parsed ? { background: parsed.hex } : undefined}
          aria-label="颜色预览"
        />
      </div>
      {parsed ? (
        <div className="lm-tool-card__result">
          <p>RGB <strong>{parsed.rgb.r}, {parsed.rgb.g}, {parsed.rgb.b}</strong></p>
          <p>HSL <strong>{parsed.hsl.h}°, {parsed.hsl.s}%, {parsed.hsl.l}%</strong></p>
          <div className="lm-tool-card__chips">
            <button
              type="button"
              className="lm-chip"
              onClick={() => setHex(rgbToHex(hslToRgb({ ...parsed.hsl, l: Math.min(100, parsed.hsl.l + 10) })))}
            >
              亮一档
            </button>
            <button
              type="button"
              className="lm-chip"
              onClick={() => setHex(rgbToHex(hslToRgb({ ...parsed.hsl, l: Math.max(0, parsed.hsl.l - 10) })))}
            >
              暗一档
            </button>
            <button
              type="button"
              className="lm-chip"
              onClick={() => {
                const { r, g, b } = hexToRgb(parsed.hex);
                setHex(rgbToHex({ r: 255 - r, g: 255 - g, b: 255 - b }));
              }}
            >
              反色
            </button>
          </div>
        </div>
      ) : (
        <p className="lm-tool-card__result lm-tool-card__result--empty">填 6 位 hex 后出结果</p>
      )}
    </section>
  );
}