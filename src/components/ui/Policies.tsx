"use client";

import { useState } from "react";
import Sheet from "./Sheet";
import policies from "../../../mobile/www/policies.json";

export default function Policies({ inline = false }: { inline?: boolean }) {
  const [selected, select] = useState<"terms" | "privacy" | null>(null);
  const policy = selected && policies[selected];
  return (
    <>
      {(["privacy", "terms"] as const).map(key => (
        <button type="button" key={key} onClick={() => select(key)} aria-haspopup="dialog"
          className={inline ? "lm-policy-link" : "lm-list-item"}>
          {inline ? "《" + policies[key].title + "》" : <><span className="lm-list-item__main">{policies[key].title}</span><span aria-hidden>›</span></>}
        </button>
      ))}
      <Sheet open={!!policy} onClose={() => select(null)} title={policy?.title}>
        {policy && <article className="lm-policy">
          <p className="lm-meta">更新于 {policies.revision}</p>
          {policy.sections.map(([title, body]) => <section key={title}><h3>{title}</h3><p>{body}</p></section>)}
        </article>}
      </Sheet>
    </>
  );
}
