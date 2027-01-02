"use client";
import { useEffect, useState } from "react";
import { catalogAccess } from "@/lib/edition/access";
import Link from "next/link";
import Sheet from "@/components/ui/Sheet";
import { checkAdmin } from "@/lib/api/admin/overview";
import { listProposals, listTagAudits, type Proposal, type History } from "@/lib/api/kits/tags";
import { scopes, type Change, type Scope } from "@/lib/kitTags/model";
import {
  Picker,
  ScopePicker,
  Photo,
  load,
  save,
  label,
  describe,
  meanings,
  type Result,
  type Row,
} from "./shared";
import css from "./tags.module.css";
const modes = {
  all: "全部",
  pending: "AI 待核验",
  conflict: "疑似矛盾",
  empty: "缺少特征",
};
const actions: Record<string, string> = {
  apply: "人工核验",
  approve: "采纳",
  reject: "驳回",
  undo: "撤销",
};
function historyText(h: History) {
  const old: Change[] = JSON.parse(h.before);
  return describe(
    JSON.parse(h.after).filter(
      (c: Change) =>
        !old.some(
          (t) =>
            t.tagId === c.tagId &&
            t.scope === c.scope &&
            t.polarity === c.polarity,
        ),
    ),
  );
}
export default function TagDesk() {
  const [allowed, set] = useState<boolean>();
  useEffect(() => {
    checkAdmin()
      .then(set)
      .catch(() => set(false));
  }, []);
  if (!allowed)
    return (
      <p role="status">
        {allowed === false
          ? "请使用管理员账号登录并检查网络。"
          : "正在核对管理权限…"}
      </p>
    );
  return catalogAccess.siteCatalog ? <CatalogDesk /> : <Desk />;
}

function CatalogDesk() {
  const [catalog, select] = useState(true);
  return <>
    <div className={css.bar} role="group" aria-label="审核目录">
      {[true,false].map(local => <button key={String(local)} type="button" className="lm-btn lm-btn--soft"
        aria-pressed={catalog === local} onClick={()=>select(local)}>{local ? "本站型号" : "共享型号"}</button>)}
    </div>
    <Desk key={String(catalog)} catalog={catalog} />
  </>;
}
function Desk({catalog=false}:{catalog?:boolean}) {
  const [query, search] = useState(""),
    [q, setQ] = useState(""),
    [tag, filter] = useState(""),
    [mode, selectMode] = useState("all"),
    [page, turn] = useState(1);
  const [result, show] = useState<Result>(),
    [queue, list] = useState<Proposal[]>([]),
    [version, refresh] = useState(0);
  const [current, edit] = useState<Row>(),
    [proposal, review] = useState<Proposal>();
  const [message, say] = useState(""),
    [busy, lock] = useState(false);
  const [queuePage, flip] = useState(1),
    [pages, count] = useState(0),
    [total, tally] = useState(0);
  useEffect(() => {
    let active = true;
    listProposals(queuePage,catalog)
      .then((r) => {
        if (active) {
          list(r.items);
          count(r.totalPages);
          tally(r.totalItems);
          if (queuePage > Math.max(1, r.totalPages)) flip(1);
        }
      })
      .catch(() => {
        if (active) say("审核队列读取失败");
      });
    return () => {
      active = false;
    };
  }, [queuePage, version, catalog]);
  useEffect(() => {
    let active = true;
    load({ q, tag, mode, ...(catalog ? {siteCatalog:"1"} : {}), page: String(page), fresh: version ? "1" : "" })
      .then((data) => {
        if (active) show(data);
      })
      .catch(() => {
        if (active) say("标签读取失败，请刷新重试");
      });
    return () => {
      active = false;
    };
  }, [q, tag, mode, page, version, catalog]);
  function open(row?: Row, p?: Proposal) {
    review(p);
    edit(row);
    say("");
  }
  async function inspect(p: Proposal) {
    try {
      const row = (await load({ id: p.kit, fresh: "1" })).items[0];
      if (!row || row.editionKey !== p.edition) {
        say("模型版本已变化，请勿沿用原提议。");
        return;
      }
      open(row, p);
    } catch {
      say("无法读取模型");
    }
  }
  const items = result?.items || [];
  function next(row: Row) {
    open(items[items.findIndex((r) => r.kitId === row.kitId) + 1]);
  }
  async function commit(
    row: Row,
    action: string,
    changes: Change[] = [],
    note = "",
    advance = false,
  ) {
    if (busy) return;
    lock(true);
    try {
      await save(row, action, { changes, note, proposal: proposal?.id });
      if (advance) next(row);
      else open();
      say("已保存 · " + actions[action]);
      refresh((v) => v + 1);
    } catch {
      say("保存失败，资料可能已更新。请刷新后重新审核。");
    } finally {
      lock(false);
    }
  }
  return (
    <div className={css.stack}>
      <div className={css.bar}>
        <Link href="/admin">‹ 运营后台</Link>
        <button
          type="button"
          className="lm-btn lm-btn--soft"
          onClick={() => {
            say("");
            refresh((v) => v + 1);
          }}
        >
          刷新数据
        </button>
      </div>
      <details className={css.panel}>
        <summary>玩家纠错 · 待处理 {total}</summary>
        {queue.map((p) => (
          <div className={css.bar} key={p.id}>
            <div>
              <small>{p.kit}</small>
              <p>{describe(JSON.parse(p.payload))}</p>
            </div>
            <button
              type="button"
              className="lm-btn lm-btn--soft"
              onClick={() => inspect(p)}
            >
              审核
            </button>
          </div>
        ))}
        {pages > 1 && (
          <div className={css.line}>
            <button
              disabled={queuePage <= 1}
              onClick={() => flip(queuePage - 1)}
            >
              上一批
            </button>
            {queuePage} / {pages}
            <button
              disabled={queuePage >= pages}
              onClick={() => flip(queuePage + 1)}
            >
              下一批
            </button>
          </div>
        )}
      </details>
      <div className={css.panel}>
        <form
          className={css.bar}
          onSubmit={(e) => {
            e.preventDefault();
            turn(1);
            setQ(query);
          }}
        >
          <input
            className="lm-input"
            aria-label="搜索模型"
            placeholder="名称、品牌、品番或模型 ID"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button className="lm-btn lm-btn--primary">搜索模型</button>
        </form>
        <div className={css.line}>
          {Object.entries(modes).map(([key, title]) => (
            <button
              key={key}
              aria-pressed={key === mode}
              onClick={() => {
                turn(1);
                selectMode(key);
              }}
            >
              {title}
            </button>
          ))}
        </div>
        <details>
          <summary>按标签批量质检 · {tag ? label(tag) : "全部标签"}</summary>
          <Picker
            value={tag}
            onChange={(v) => {
              filter(v === tag ? "" : v);
              turn(1);
            }}
          />
        </details>
        {result && (
          <div className={css.line}>
            <strong>{result.total} 款</strong>
            <span>AI 标注 {result.ai}</span>
            <span>
              AI 复核通过 {result.acceptedAI} /{" "}
              {result.acceptedAI + result.rejectedAI}
            </span>
            <span>已核验 {result.verified}</span>
            <span>已否定 {result.rejected}</span>
            <span>疑似矛盾 {result.conflicts} 款</span>
          </div>
        )}
        <small>
          AI
          复核仅统计已确认或否定的识别结果，不能代表全库准确率。多图支持仍属线索。
        </small>
      </div>
      <div className={css.bar}>
        <button
          type="button"
          className="lm-btn lm-btn--primary"
          disabled={!items.length || busy}
          onClick={() => open(items[0])}
        >
          快速质检
        </button>
        <div className={css.line}>
          <button disabled={page === 1} onClick={() => turn(page - 1)}>
            上一页
          </button>
          {page} / {Math.max(1, Math.ceil((result?.total || 0) / 24))}
          <button
            disabled={page * 24 >= (result?.total || 0)}
            onClick={() => turn(page + 1)}
          >
            下一页
          </button>
        </div>
      </div>
      {message && <p role="status">{message}</p>}
      {result && !items.length && <p>暂无符合条件的模型</p>}
      <div className={css.grid}>
        {items.map((row) => {
          const target = row.tags.find((t) => t.tagId === tag);
          return (
            <article key={row.kitId} className={css.card}>
              <Photo src={target?.images[0] || row.images[0]} alt={row.name} />
              <strong>{row.name}</strong>
              <small>
                {row.conflicts.join("、") || row.brand} · {row.tags.length} 项
              </small>
              {target && (
                <>
                  <small>
                    {target.label} ·{" "}
                    {target.status === "verified"
                      ? "已核验"
                      : target.status === "rejected"
                        ? "已否定"
                        : target.evidenceCount + " 图支持"}
                  </small>
                  <div className={css.line}>
                    {(["present", "absent"] as const).map((p) => (
                      <button
                        disabled={busy}
                        key={p}
                        onClick={() =>
                          commit(row, "apply", [
                            { tagId: tag, scope: target.scope, polarity: p },
                          ])
                        }
                      >
                        {meanings[p]}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <button
                type="button"
                className="lm-btn lm-btn--soft"
                onClick={() => open(row)}
              >
                核对标签
              </button>
            </article>
          );
        })}
      </div>
      <Sheet
        toggleOnGrip
        open={!!current}
        onClose={() => {
          if (!busy) open();
        }}
        title={proposal ? "审核玩家纠错" : "快速质检"}
      >
        {current && (
          <Editor
            key={current.kitId}
            row={current}
            proposal={proposal}
            busy={busy}
            message={message}
            commit={commit}
            next={() => next(current)}
            initial={tag}
          />
        )}
      </Sheet>
    </div>
  );
}
function Editor({
  row,
  proposal,
  busy,
  message,
  commit,
  next,
  initial,
}: {
  row: Row;
  proposal?: Proposal;
  busy: boolean;
  message: string;
  commit: (
    row: Row,
    action: string,
    changes?: Change[],
    note?: string,
    advance?: boolean,
  ) => void;
  next: () => void;
  initial: string;
}) {
  const [target, select] = useState(initial || row.tags[0]?.tagId || "");
  const [scope, range] = useState<Scope>(
    row.tags.find((t) => t.tagId === target)?.scope || "unknown",
  );
  const [reason, write] = useState(""),
    [changes, stage] = useState<Change[]>([]);
  const [history, list] = useState<History[]>([]);
  const [index, move] = useState(
    Math.max(0, row.images.indexOf(proposal?.image || "")),
  );
  useEffect(() => {
    listTagAudits(row.kitId, row.editionKey)
      .then((r) => list(r.items))
      .catch(() => list([]));
  }, [row]);
  function choose(id: string) {
    select(id);
    const evidence = row.tags.find((t) => t.tagId === id)?.images[0];
    if (evidence && row.images.includes(evidence))
      move(row.images.indexOf(evidence));
    range(
      changes.find((t) => t.tagId === id)?.scope ||
        row.tags.find((t) => t.tagId === id)?.scope ||
        "unknown",
    );
  }
  function mark(p: Change["polarity"]) {
    if (
      target &&
      changes.length >= 24 &&
      !changes.some((c) => c.tagId === target)
    )
      return;
    if (target)
      stage([
        ...changes.filter((c) => c.tagId !== target),
        { tagId: target, scope, polarity: p },
      ]);
  }
  function apply(advance = false) {
    if (changes.length) commit(row, "apply", changes, reason, advance);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        busy ||
        proposal ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.altKey ||
        e.metaKey
      )
        return;
      if (e.ctrlKey) {
        if (e.key === "z") {
          e.preventDefault();
          stage(changes.slice(0, -1));
        }
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const tag = row.tags[Number(e.key) - 1];
        if (tag) choose(tag.tagId);
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        move(
          Math.max(
            0,
            Math.min(
              row.images.length - 1,
              index + (e.key === "ArrowRight" ? 1 : -1),
            ),
          ),
        );
      }
      if (e.key === "a") mark("present");
      if (e.key === "x") mark("absent");
      if (e.key === "s") next();
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        apply(true);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className={css.stack}>
      <strong>
        {row.brand} · {row.name}
      </strong>
      <div className={css.layout}>
        <div className={css.stack}>
          <Photo src={row.images[index]} alt={row.name} />
          <div className={css.strip}>
            {row.images.map((src, i) => (
              <button
                key={src}
                aria-pressed={i === index}
                onClick={() => move(i)}
              >
                <Photo src={src} alt={"图 " + (i + 1)} />
              </button>
            ))}
          </div>
        </div>
        <div className={css.stack}>
          {row.conflicts.length > 0 && (
            <strong>待核对 · {row.conflicts.join("、")}</strong>
          )}
          <div className={css.line}>
            {row.tags.map((t) => (
              <button
                key={t.tagId}
                aria-pressed={target === t.tagId}
                onClick={() => choose(t.tagId)}
              >
                {t.label} ·{" "}
                {t.status === "verified"
                  ? "已核验"
                  : t.status === "rejected"
                    ? "已否定"
                    : t.status === "disputed"
                      ? "存疑"
                      : "AI " + t.evidenceCount + " 图"}{" "}
                · {scopes[t.scope]}
              </button>
            ))}
          </div>
          {proposal ? (
            <>
              <strong>{describe(JSON.parse(proposal.payload))}</strong>
              <p>{proposal.note}</p>
              {proposal.image && !row.images.includes(proposal.image) && (
                <small>参考图已变化，请重新核对。</small>
              )}
            </>
          ) : (
            <>
              <details>
                <summary>补充标签</summary>
                <Picker value={target} onChange={choose} />
              </details>
              <strong>{target ? label(target) : "请先选择标签"}</strong>
              <ScopePicker value={scope} onChange={range} />
              <div className={css.line}>
                {(Object.keys(meanings) as Change["polarity"][]).map((p) => (
                  <button key={p} disabled={!target} onClick={() => mark(p)}>
                    {meanings[p]}
                  </button>
                ))}
              </div>
              <small>
                数字选标签，左右键切图，A 确认，X 否定，S
                跳过。只保存已选择的结论，每次最多 24 项。
              </small>
              {changes.length > 0 && (
                <div className={css.line}>
                  {changes.map((c) => (
                    <button
                      key={c.tagId}
                      onClick={() => stage(changes.filter((x) => x !== c))}
                    >
                      {describe([c])} ×
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <input
        className="lm-input"
        aria-label="审核说明"
        value={reason}
        maxLength={300}
        placeholder="审核说明（选填）"
        onChange={(e) => write(e.target.value)}
      />
      <div className={css.line}>
        {proposal ? (
          <>
            <button
              disabled={busy}
              onClick={() => commit(row, "approve", [], reason)}
            >
              采纳
            </button>
            <button
              disabled={busy}
              onClick={() => commit(row, "reject", [], reason)}
            >
              驳回
            </button>
          </>
        ) : (
          <>
            <button disabled={busy} onClick={next}>
              跳过
            </button>
            <button disabled={busy || !changes.length} onClick={() => apply()}>
              保存
            </button>
            <button
              disabled={busy || !changes.length}
              onClick={() => apply(true)}
            >
              保存并下一款
            </button>
          </>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      <details>
        <summary>最近操作 · {history.length}</summary>
        {history.map((h) => (
          <div key={h.id} className={css.line}>
            <small>
              {h.created.slice(0, 16)} · {h.actor} · {actions[h.action]}{" "}
              {historyText(h)} {h.reason}
            </small>
            {h.id === row.head && h.action !== "undo" && (
              <button
                disabled={busy}
                onClick={() => commit(row, "undo", [], reason)}
              >
                撤销此操作
              </button>
            )}
          </div>
        ))}
      </details>
    </div>
  );
}
