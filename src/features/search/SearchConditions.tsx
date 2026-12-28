import { withoutCondition, type searchIntent } from "@/lib/searchIntent";

export default function SearchConditions({ intent, onChange }: {
  intent: ReturnType<typeof searchIntent>;
  onChange: (next: string) => void;
}) {
  if (!intent.chips.length) return null;
  return <div className="lm-kit-query-tools lm-search-conditions" role="group" aria-label="已识别的搜索条件">
    <span>{intent.filter ? "筛选模型" : "搜索条件"}</span>
    {intent.chips.map(({ label }, index) => (
      <button key={index} type="button" className="lm-chip lm-chip--active"
        aria-label={"移除条件 " + label} onClick={() => onChange(withoutCondition(intent.chips, index))}>
        <span className="lm-ellipsis-1">{label}</span> <span aria-hidden>×</span>
      </button>
    ))}
  </div>;
}
