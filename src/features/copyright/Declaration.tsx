import Link from "next/link";
import ChoiceMenu from "@/components/ui/ChoiceMenu";

export const blankRights = { origin: "", source: "", grant: "", agree: false };
type Rights = typeof blankRights;
export function declaration(value: Rights, license = "online") {
  const grant = license === "online" ? "view" : value.grant;
  if (
    !value.agree ||
    !value.origin ||
    !grant ||
    (!["own", "photo"].includes(value.origin) && value.source.trim().length < 5)
  )
    return undefined;
  return JSON.stringify({ ...value, grant, version: 1 });
}
export function Declaration({
  value,
  onChange,
  license = "online",
  model = false,
}: {
  value: Rights;
  onChange: (v: Rights) => void;
  license?: string;
  model?: boolean;
}) {
  const update = (patch: Partial<Rights>) => onChange({ ...value, agree: false, ...patch });
  return (
    <section className="lm-auth__field lm-flow-wrap" aria-label="版权声明">
      <h3 className="lm-section-title">创作来源与授权</h3>
      <ChoiceMenu
        label="创作来源"
        value={value.origin}
        onChange={(origin) => update({ origin, source: "" })}
        options={[
          { value: "", label: "请选择来源" },
          { value: "own", label: "本人原创" },
          ...(model ? [] : [{ value: "photo", label: "本人实拍" }]),
          { value: "adapt", label: "获准改作" },
          { value: "permission", label: "已获权利人授权" },
          { value: "open", label: "开放许可" },
        ]}
      />
      {value.origin && !["own", "photo"].includes(value.origin) && (
        <label>
          原作者、出处和许可依据（至少 5 字，仅供核验）
          <textarea
            className="lm-textarea"
            maxLength={500}
            placeholder="填写原作链接、许可名称或授权凭据，勿填证件号码"
            value={value.source}
            onChange={(e) => update({ source: e.target.value })}
          />
        </label>
      )}
      {license !== "online" && (
        <ChoiceMenu
          label="允许的个人用途"
          value={value.grant}
          onChange={(grant) => update({ grant })}
          options={[
            { value: "", label: "请选择下载用途" },
            { value: "print", label: "仅个人打印" },
            { value: "remix", label: "个人打印和非商用改作" },
          ]}
        />
      )}
      <p className="lm-meta">
        <Link className="lm-product-link" href="/copyright/rules" target="_blank">查看投稿协议和使用许可</Link>。请确保所选范围符合原许可。下载不含商用、转售或再分发权。必要署名与许可链接请写入公开介绍。
      </p>
      <label className="lm-mod-publish__confirm">
        <input type="checkbox" checked={value.agree} onChange={(e) => update({ agree: e.target.checked })} />
        我有权发布本次图文和文件，授权乐模存储、转换、公开展示，并按所选范围提供下载和使用。
      </label>
    </section>
  );
}
