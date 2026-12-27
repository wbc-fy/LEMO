"use client";

import s from "./journal.module.css";

export function TextField({
  label,
  value,
  set,
  numeric = false,
  placeholder = "",
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <label className={s.field}>
      {label}
      <input
        className="lm-input"
        placeholder={placeholder}
        inputMode={numeric ? "decimal" : "text"}
        value={value}
        onChange={(e) => {
          if (!numeric || /^\d{0,7}(\.\d{0,2})?$/.test(e.target.value)) set(e.target.value);
        }}
      />
    </label>
  );
}
