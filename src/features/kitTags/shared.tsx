"use client";
import ReviewImage from "@/components/ui/ReviewImage";
import { useState } from "react";
export { load, save, type Row, type Result } from "@/lib/api/kits/tags";
import {
  dictionary,
  scopes,
  type Scope,
  type Change,
} from "@/lib/kitTags/model";
import css from "./tags.module.css";
export const label = (id: string) =>
  dictionary.find((d) => d.tagId === id)?.label || id;
export const meanings = { present: "确认", absent: "否定", unknown: "存疑" };
export const describe = (changes: Change[]) =>
  changes
    .map(
      (c) =>
        meanings[c.polarity] +
        "「" +
        label(c.tagId) +
        "」" +
        (c.scope !== "unknown" ? " · " + scopes[c.scope] : ""),
    )
    .join("，");
export function Picker({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [q, set] = useState("");
  const options = dictionary.filter((d) =>
    [d.label, ...d.aliases].some((s) => s.includes(q.trim())),
  );
  return (
    <div className={css.stack}>
      <input
        className="lm-input"
        aria-label="查找标签"
        placeholder="输入标准词或别名，如白毛"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      <div className={css.choices}>
        {options.map((d) => (
          <button
            key={d.tagId}
            type="button"
            aria-pressed={value === d.tagId}
            onClick={() => onChange(d.tagId)}
          >
            {d.label}
          </button>
        ))}
        {!options.length && <small>词典中没有这个标签，请换个关键词。</small>}
      </div>
    </div>
  );
}
export function ScopePicker({
  value,
  onChange,
}: {
  value: Scope;
  onChange: (v: Scope) => void;
}) {
  return (
    <div className={css.line}>
      {(Object.keys(scopes) as Scope[]).map((s) => (
        <button
          type="button"
          key={s}
          aria-pressed={s === value}
          onClick={() => onChange(s)}
        >
          {scopes[s]}
        </button>
      ))}
    </div>
  );
}
export function Photo({ src, alt }: { src?: string; alt: string }) {
  const [failed, set] = useState("");
  return src && src !== failed ? (
    <ReviewImage
      loading="lazy"
      className={css.photo}
      alt={alt}
      src={src}
      onError={() => set(src)}
    />
  ) : (
    <span className={css.photo}>暂无参考图</span>
  );
}
