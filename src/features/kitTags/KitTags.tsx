"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Sheet from "@/components/ui/Sheet";
import { useAuth } from "@/features/auth/useAuth";
import { scopes, usable, type Scope, type Change } from "@/lib/kitTags/model";
import {
  Picker,
  ScopePicker,
  Photo,
  save,
  load,
  label,
  type Row,
} from "./shared";
import css from "./tags.module.css";
export default function KitTags({ id }: { id: string }) {
  const { user, isRemote, ready } = useAuth();
  const [row, set] = useState<Row>();
  const [open, toggle] = useState(false);
  const [target, choose] = useState("");
  const [replacement, select] = useState("");
  const [scope, range] = useState<Scope>("unknown");
  const [note, write] = useState("");
  const [image, pick] = useState("");
  const [busy, lock] = useState(false);
  const [message, say] = useState("");
  const [reason, explain] = useState("没有该特征");
  useEffect(() => {
    let active = true;
    set(undefined);
    say("");
    if (ready && isRemote)
      load({ id })
        .then((r) => {
          if (active) set(r.items[0]);
        })
        .catch(() => {
          if (active) say("外观资料暂不可用");
        });
    return () => {
      active = false;
    };
  }, [id, ready, isRemote, user?.id]);
  if (!row) return message ? <small role="status">{message}</small> : null;
  const tags = row.tags.filter(usable);
  const adding = !target || reason === "识别有误";
  const adjust = reason === "调整范围" && !!target;
  function start(t = "") {
    choose(t);
    select("");
    range("unknown");
    explain("没有该特征");
    say("");
    toggle(true);
  }
  async function submit() {
    if (!row || busy) return;
    const changes: Change[] = [];
    if (target)
      changes.push({
        tagId: target,
        scope: adjust ? scope : "unknown",
        polarity: adjust ? "present" : "absent",
      });
    if (adding)
      changes.push({ tagId: replacement, scope, polarity: "present" });
    lock(true);
    try {
      await save(row, "submit", {
        changes,
        image,
        note: (target ? reason : "补充特征") + " · " + note,
      });
      say("已提交审核，感谢你完善资料。");
      toggle(false);
      write("");
      pick("");
    } catch {
      say("提交失败，请检查是否已有相同提议，或刷新资料重试。");
    } finally {
      lock(false);
    }
  }
  return (
    <section className={"lm-product-panel " + css.stack} aria-label="外观特征">
      <div className={css.bar}>
        <strong>外观特征</strong>
        <button
          type="button"
          className="lm-product-link"
          onClick={() => start()}
        >
          补充或纠错
        </button>
      </div>
      <div className={css.line}>
        {tags.map((t) => (
          <button type="button" key={t.tagId} onClick={() => start(t.tagId)}>
            {t.label}
            {t.status === "verified" ? " ✓" : " · AI"}
            {t.scope !== "unknown" && " · " + scopes[t.scope]}
          </button>
        ))}
      </div>
      <small>
        {tags.length
          ? "✓ 表示已核验。AI 识别仅供参考，点选特征可纠错。"
          : "暂无可展示的特征，欢迎补充。"}
      </small>
      {!open && message && <p role="status">{message}</p>}
      <Sheet
        toggleOnGrip
        open={open}
        onClose={() => toggle(false)}
        title="完善外观特征"
      >
        <div className={css.stack}>
          <strong>{row.name}</strong>
          {!user ? (
            <Link
              className="lm-btn lm-btn--primary"
              href={"/login?returnTo=/kits/" + id}
            >
              登录后参与纠错
            </Link>
          ) : (
            <>
              <div className={css.line}>
                <button
                  type="button"
                  aria-pressed={!target}
                  onClick={() => start()}
                >
                  补充特征
                </button>
                {tags.map((t) => (
                  <button
                    type="button"
                    key={t.tagId}
                    aria-pressed={target === t.tagId}
                    onClick={() => start(t.tagId)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {target && (
                <div className={css.line}>
                  {["没有该特征", "识别有误", "调整范围", "属于其他产品"].map(
                    (r) => (
                      <button
                        type="button"
                        key={r}
                        aria-pressed={reason === r}
                        onClick={() => explain(r)}
                      >
                        {r}
                      </button>
                    ),
                  )}
                </div>
              )}
              {adding && (
                <>
                  <strong>
                    正确特征 {replacement && "· " + label(replacement)}
                  </strong>
                  <Picker value={replacement} onChange={select} />
                </>
              )}
              {(adding || adjust) && (
                <>
                  <strong>适用范围</strong>
                  <ScopePicker value={scope} onChange={range} />
                </>
              )}
              {row.images.length > 0 && (
                <>
                  <strong>参考图（选填）</strong>
                  <div className={css.strip}>
                    {row.images.map((src, i) => (
                      <button
                        key={src}
                        type="button"
                        aria-pressed={image === src}
                        onClick={() => pick(src === image ? "" : src)}
                      >
                        <Photo src={src} alt={"图 " + (i + 1)} />
                      </button>
                    ))}
                  </div>
                </>
              )}
              <textarea
                maxLength={260}
                className="lm-textarea"
                aria-label="补充说明"
                placeholder="补充说明（选填）"
                value={note}
                onChange={(e) => write(e.target.value)}
              />
              <button
                type="button"
                className="lm-btn lm-btn--primary"
                disabled={
                  busy ||
                  (adding && (!replacement || replacement === target)) ||
                  (adjust && scope === "unknown")
                }
                onClick={submit}
              >
                提交纠错
              </button>
              {message && <p role="status">{message}</p>}
            </>
          )}
        </div>
      </Sheet>
    </section>
  );
}
