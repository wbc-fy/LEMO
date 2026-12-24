"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { pb } from "@/lib/pocketbase";

const path = "/api/lemo/safety";
const kinds = { guardian:"监护人举报与权益请求", guardianAppeal:"监护人申诉", bullying:"网络欺凌求助", report: "违法有害信息举报", complaint: "服务或权益投诉", appeal: "账号或内容申诉" };
const states = { pending: "等待处理", reviewing: "正在核查", closed: "已结案" };
const conclusions = {
  removed: "已处理违规内容",
  restricted: "已限制账号",
  dismissed: "未认定违规",
  explained: "已说明处理情况",
};
const reconsider = { upheld: "维持原处置", corrected: "已纠正原处置" };
const decisions = { reviewing: "开始核查", reopened: "申请复核", ...conclusions, ...reconsider };
function options(values: Record<string, string>) {
  return Object.entries(values).map(([value, label]) => ({ value, label }));
}
type Result = {
  status: keyof typeof states;
  reply: string;
  canAppeal: boolean;
  decision: keyof typeof decisions;
};
function send<T>(body: object, admin = false) {
  return pb().send<T>(admin ? path + "/review" : path, { method: "POST", body, requestKey: null });
}

export function SafetyTickets() {
  const [detail, setDetail] = useState("");
  const [kind, setKind] = useState("report");
  const [ticket, setTicket] = useState("");
  const [result, setResult] = useState<Result>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [appeal, setAppeal] = useState("");
  function reset(value: string) {
    setTicket(value);
    setMessage("");
    setResult(undefined);
    setAppeal("");
  }
  async function submit(mode: "new" | "query" | "appeal") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (mode === "new") {
        const data = await send<{ ticket: string }>({ kind, detail: detail.trim() });
        reset(data.ticket);
        setDetail("");
        setMessage("已受理。请复制下方回执码，丢失后无法补发。");
      } else {
        const data = await send<Result>(mode === "query" ? { ticket } : { ticket, appeal: appeal.trim() });
        setResult(data);
        setAppeal("");
        if (mode === "appeal") setMessage("已申请复核，请保留原回执码。");
      }
    } catch (err) {
      setMessage(
        (err as { status?: number }).status === 429
          ? "请求频繁，请稍后重试"
          : mode === "new"
            ? "未确认受理，请稍后重试"
            : "请核对回执码，稍后重新查询",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="safety" className="lm-auth__field lm-flow-wrap">
      <h2 className="lm-section-title">投诉、举报与申诉</h2>
      <p className="lm-meta">孩子或监护人可选择网络欺凌求助、监护人举报或申诉。请私下保存时间、编号与截图，先拉黑并停止接触。勿上传证件、联系方式或儿童真实姓名。涉及人身危险请立即报警。回执仅供查件和复核，不证明监护关系。</p>
      <p className="lm-meta">
        无需登录。请写明站内链接或编号、发生时间、问题和诉求。申诉请附乐模号或举报编号及异议依据。不要填写密码、验证码、证件号或他人隐私。
      </p>
      <p className="lm-meta">
        管理员仅为核查和复核处理工单。结案满 200 天后定期清理。持码可查答复和申请复核，请勿分享。
      </p>
      <ChoiceMenu
        label="问题类型"
        options={options(kinds)}
        value={kind}
        onChange={(value) => {
          if (!busy) setKind(value);
        }}
      />
      <textarea
        className="lm-textarea"
        aria-label="问题说明"
        placeholder="问题说明（8 至 800 字）"
        maxLength={800}
        disabled={busy}
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
      />
      <Button
        variant="soft"
        disabled={busy || !!ticket || detail.trim().length < 8}
        onClick={() => void submit("new")}
      >
        提交给管理员
      </Button>
      <label className="lm-field__label" htmlFor="ticket">
        回执码（提交新问题前请保存并清空）
      </label>
      <input
        id="ticket"
        className="lm-input"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        disabled={busy}
        value={ticket}
        onFocus={(e) => e.target.select()}
        onChange={(e) => reset(e.target.value.trim())}
      />
      {message && (
        <p role="status" className="lm-meta">
          {message}
        </p>
      )}
      <Button variant="soft" disabled={busy || ticket.length !== 32} onClick={() => void submit("query")}>
        查询处理结果
      </Button>
      {result && (
        <p role="status">
          {states[result.status]} {decisions[result.decision]} {result.reply}
        </p>
      )}
      {result?.canAppeal && (
        <>
          <textarea
            className="lm-textarea"
            aria-label="复核理由"
            placeholder="说明异议和新依据（8 至 800 字）"
            maxLength={800}
            disabled={busy}
            value={appeal}
            onChange={(e) => setAppeal(e.target.value)}
          />
          <Button disabled={busy || appeal.trim().length < 8} onClick={() => void submit("appeal")}>
            申请复核（限一次）
          </Button>
        </>
      )}
      {ticket && (
        <Button variant="soft" disabled={busy} onClick={() => reset("")}>
          清空回执和查询结果
        </Button>
      )}
    </section>
  );
}

type Item = {
  id: string;
  kind: keyof typeof kinds;
  detail: string;
  appeal: string;
  status: keyof typeof states;
  revision: number;
  created: number;
  updated: number;
};
type Entry = {
  item: Item;
  events: {
    actor: string;
    created: number;
    revision: number;
    decision: keyof typeof decisions;
    note: string;
    reply: string;
  }[];
};
type Queue = {
  changes?: {
    seq: number;
    kind: "users" | "posts" | "mod_parts";
    target: string;
    previous: string;
    current: string;
    created: number;
  }[];
  items: Entry[];
  more: boolean;
};
type Action = { id: string; revision: number; decision: string; note: string; reply: string };

function CaseReview({ entry, busy, save }: { entry: Entry; busy: boolean; save: (action: Action) => void }) {
  const { item, events } = entry;
  const [note, setNote] = useState("");
  const [reply, setReply] = useState("");
  const [decision, setDecision] = useState("");
  const choices = options(item.appeal || item.kind === "appeal" ? reconsider : conclusions);
  if (item.status === "pending") choices.unshift({ value: "reviewing", label: decisions.reviewing });
  const reviewing = decision === "reviewing";
  return (
    <article className="lm-auth__field lm-flow-wrap">
      <strong>
        {kinds[item.kind]} · {states[item.status]} · {item.id}
      </strong>
      <time className="lm-meta">{new Date(item.created).toLocaleString("zh-CN")}</time>
      {item.status !== "closed" && Date.now() - item.updated >= 86400000 && (
        <strong>超过 24 小时未更新</strong>
      )}
      <p>{item.detail}</p>
      {item.appeal && <p>复核理由 · {item.appeal}</p>}
      {events.map((event) => (
        <p key={event.revision} className="lm-meta">
          {new Date(event.created).toLocaleString("zh-CN")} · {event.actor || "持码人"} ·{" "}
          {decisions[event.decision]}
          {event.note && <> · 内部依据 {event.note}</>}
          {event.reply && <> · 公开答复 {event.reply}</>}
        </p>
      ))}
      {item.status !== "closed" && (
        <>
          <ChoiceMenu
            label="处理方式"
            value={decision}
            options={[{ value: "", label: "选择处理方式" }, ...choices]}
            onChange={(value) => {
              if (!busy) setDecision(value);
            }}
          />
          <textarea
            aria-label="内部核查依据"
            className="lm-textarea"
            maxLength={500}
            disabled={busy}
            placeholder="仅管理员可见，记录目标编号、依据和已执行措施（4 至 500 字）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {!reviewing && (
            <textarea
              aria-label="处理结果"
              className="lm-textarea"
              maxLength={500}
              disabled={busy}
              placeholder="持码者可见，说明原因和结果，勿披露个人信息（4 至 500 字）"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
          )}
          <Button
            disabled={busy || !decision || note.trim().length < 4 || (!reviewing && reply.trim().length < 4)}
            onClick={() => save({ id: item.id, revision: item.revision, decision, note, reply })}
          >
            {reviewing ? "记录核查进度" : "回复并结案"}
          </Button>
        </>
      )}
    </article>
  );
}

export function SafetyReview() {
  const [queue, setQueue] = useState<Queue>();
  const [closed, setClosed] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(history = false, index = 0, action?: Action, changes = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action) await send(action, true);
      const data = await send<Queue>({ closed: history, page: index, changes }, true);
      setClosed(history);
      setPage(index);
      setQueue(data);
    } catch {
      setQueue(undefined);
      setError("请刷新队列核对处理状态和账号权限");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="lm-auth__field">
      <h2 className="lm-section-title">帮助中心工单</h2>
      <Button variant="soft" disabled={busy} onClick={() => void load()}>
        查看待处理投诉与申诉
      </Button>
      <Button variant="soft" disabled={busy} onClick={() => void load(true)}>
        查看已结案记录
      </Button>
      <Button variant="soft" disabled={busy} onClick={() => void load(false, 0, undefined, true)}>
        查看封禁和内容状态变更
      </Button>
      {queue && (
        <>
          <strong>
            {queue.changes ? "状态变更" : closed ? "已结案" : "待处理"} · 第 {page + 1} 页
          </strong>
          {queue.changes?.map((row) => (
            <p className="lm-meta lm-flow-wrap" key={row.seq}>
              {new Date(row.created).toLocaleString("zh-CN")} ·{" "}
              {{ users: "账号", posts: "帖子", mod_parts: "改件" }[row.kind]} {row.target} · {row.previous} →{" "}
              {row.current}
            </p>
          ))}
          {!queue.changes && !closed && (
            <p className="lm-meta">
              请核实身份和站内证据，先在原管理入口执行下架、封禁或纠正，再登记结论。工单不会自动更改账号或内容。
            </p>
          )}
          {!(queue.changes ?? queue.items).length && <p>本页暂无记录</p>}
          {queue.items.map((entry) => (
            <CaseReview
              key={entry.item.id + ":" + entry.item.revision}
              entry={entry}
              busy={busy}
              save={(action) => void load(false, page, action)}
            />
          ))}
          {page > 0 && (
            <Button disabled={busy} onClick={() => void load(closed, page - 1, undefined, !!queue.changes)}>
              上一页记录
            </Button>
          )}
          {queue.more && (
            <Button disabled={busy} onClick={() => void load(closed, page + 1, undefined, !!queue.changes)}>
              下一页记录
            </Button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
