import { fitLabels } from "@/lib/config";
import type { FitDeclaration, FitStatus, Kit } from "@/lib/types";

export function FitFields({ kit, locked, value, onChange }: {
  kit: Kit;
  locked: boolean;
  value: FitDeclaration;
  onChange: (value: FitDeclaration) => void;
}) {
  return (
    <fieldset className="lm-publish__field lm-fit" disabled={locked}>
      <legend className="lm-field__label">{kit.name}</legend>
      <p className="lm-meta">{locked ? "已有实测记录。如需更正，请联系运营。" :
        "作品公开后，声明和证据将一并公开。请勿填写私人信息。作者声明不会自动成为实测结论。"}</p>
      <label>作者声明
        <select className="lm-input" value={value.claim}
          onChange={(event) => onChange({ ...value, claim: event.target.value as FitStatus })}>
          {Object.entries(fitLabels).map(([code, label]) => (
            <option key={code} value={code}>{code === "confirmed" ? "自报适配，待核验" : label}</option>
          ))}
        </select>
      </label>
      <label>安装条件{value.claim === "conditional" ? "（必填）" : ""}
        <input className="lm-input" value={value.conditions} maxLength={240} placeholder="版本、对应接口、所需处理"
          onChange={(event) => onChange({ ...value, conditions: event.target.value })} />
      </label>
      <label>公开证据来源{value.claim !== "unverified" ? "（必填）" : ""}
        <textarea className="lm-textarea" value={value.evidence} maxLength={320} placeholder="注明作品实装图序号、说明出处或反证细节"
          onChange={(event) => onChange({ ...value, evidence: event.target.value })} />
      </label>
    </fieldset>
  );
}
