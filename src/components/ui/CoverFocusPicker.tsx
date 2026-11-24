"use client";

/** 封面取景调整（帖子与改件投稿共用）：双比例预览 + 水平/垂直焦点滑杆。
 *  焦点 = [x%, y%]，消费端 Cover objectPosition；样式走 forms.css 的 lm-cover-focus。 */
export default function CoverFocusPicker({
  src,
  focus,
  onChange,
}: {
  src: string;
  focus?: [number, number];
  onChange: (next: [number, number]) => void;
}) {
  return (
    <details className="lm-cover-focus">
      <summary>调整封面构图</summary>
      <div className="lm-cover-focus__previews">
        {(["手机 · 4:5", "桌面 · 16:9"] as const).map((label) => (
          <figure key={label}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={label + "封面预览"} style={{ objectPosition: `${focus?.[0] ?? 50}% ${focus?.[1] ?? 50}%` }} />
            <figcaption className="lm-meta">{label}</figcaption>
          </figure>
        ))}
      </div>
      {(["水平焦点", "垂直焦点"] as const).map((label, axis) => (
        <label className="lm-cover-focus__axis" key={label}>{label}
          <input type="range" min="0" max="100" value={focus?.[axis] ?? 50} onChange={(e) => {
            const next: [number, number] = [focus?.[0] ?? 50, focus?.[1] ?? 50];
            next[axis] = Number(e.target.value);
            onChange(next);
          }} />
        </label>
      ))}
    </details>
  );
}