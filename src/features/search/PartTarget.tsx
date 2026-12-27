import { displayKitTitle } from "@/lib/kitText";
import { useState } from "react";
import type { usePartTarget } from "./usePartTarget";

export default function PartTarget({ target, onPick, modelsOnly }: {
  target: ReturnType<typeof usePartTarget>;
  onPick: (id: string) => void;
  modelsOnly: boolean;
}) {
  const { candidates, selected, more, load, loading, error } = target;
  const [window, setWindow] = useState({ model: "", count: 4 });
  const count = window.model === target.model ? window.count : 4;
  const visible = candidates.slice(0, count);
  const hidden = candidates.length > count;
  if (!candidates.length && !error && !more) return null;
  return <div className="lm-kit-query-tools" role="group" aria-label="按型号找改件">
    <span>{modelsOnly ? "查适配改件" : "改件适配"}</span>
    {!modelsOnly && candidates.length > 0 && <button type="button" aria-pressed={!selected}
      className={"lm-chip" + (!selected ? " lm-chip--active" : "")}
      onClick={() => onPick("")}>按原词搜索</button>}
    {visible.map(kit => {
      const active = !modelsOnly && selected?.id === kit.id;
      const title = displayKitTitle(kit);
      const spec = [kit.grade === "other" ? undefined : kit.grade, kit.scale, kit.version, kit.productNo]
        .filter(value => value && !title.toLowerCase().includes(value.toLowerCase()));
      const label = [title, ...spec].join(" · ");
      return <button key={kit.id} type="button" aria-pressed={active}
        className={"lm-chip" + (active ? " lm-chip--active" : "")}
        title={label} aria-label={label} onClick={() => onPick(kit.id)}>
        {label.length > 45 ? label.slice(0, 28) + "…" + label.slice(-15) : label}
      </button>;
    })}
    {(hidden || more || error) && <button type="button" className="lm-product-link" disabled={loading}
      onClick={() => {
        setWindow({ model: target.model, count: count + 4 });
        if (!hidden) load();
      }}>{error ? "重试适配型号" : "更多型号"}</button>}
  </div>;
}
