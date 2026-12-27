"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { IconSend } from "@/components/ui/Icons";

export type Kind = "post" | "comment" | "message";
export type Draft =
  | { type: "post" }
  | { type: "comment"; postId: number; title: string }
  | { type: "message"; recipient?: string }
  | { type: "report"; kind: Kind; target: number };

export type Write = (path: string, data: object, success: string) => Promise<boolean>;

const labels = {
  post: { title: "发帖", field: "帖子正文", action: "提交审核", limit: 2000 },
  comment: { title: "写评论", field: "评论内容", action: "提交审核", limit: 500 },
  message: { title: "写私信", field: "私信内容", action: "发送私信", limit: 500 },
  report: { title: "举报", field: "举报原因", action: "提交举报", limit: 300 },
};

/** 草稿仅在当前会话的抽屉内保存。写入失败时保留文字，让用户决定是否重试。 */
export default function BoardComposer({ draft, subject, busy, write, onClose }: {
  draft: Draft;
  subject: string;
  busy: boolean;
  write: Write;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [to, setTo] = useState(draft.type === "message" ? draft.recipient ?? "" : "");
  const recipient = to.trim();
  const body = text.trim();
  const label = labels[draft.type];
  const invalid = draft.type === "message" && (!/^[A-Za-z0-9]{32}$/.test(recipient) || recipient === subject);

  async function submit() {
    if (busy || !body || invalid || (draft.type === "post" && !title.trim())) return;
    switch (draft.type) {
      case "post":
        return write("/v1/posts", { title: title.trim(), body }, "帖子已提交审核");
      case "comment":
        return write("/v1/comments", { postId: draft.postId, body }, "评论已提交审核");
      case "message":
        return write("/v1/messages", { recipient, body }, "私信已发送");
      case "report":
        return write("/v1/report", { kind: draft.kind, target: draft.target, body }, "举报已提交");
    }
  }

  return (
    <Sheet open onClose={() => { if (!busy) onClose(); }} title={label.title}>
      <form autoComplete="off" className="lm-col lm-col--loose lm-board__form" onSubmit={async event => {
        event.preventDefault();
        if (await submit()) onClose();
      }}>
        {draft.type === "post" && (
          <label className="lm-field">
            <span className="lm-field__label">帖子标题</span>
            <input className="lm-input" value={title} maxLength={80} disabled={busy}
              placeholder="想和模友讨论什么？" onChange={event => setTitle(event.target.value)} />
          </label>
        )}
        {draft.type === "comment" && <p className="lm-ellipsis-2">回应《{draft.title}》</p>}
        {draft.type === "message" && (
          <label className="lm-field">
            <span className="lm-field__label">收件人社区号</span>
            <input className="lm-input" value={to} disabled={busy} autoComplete="off" autoCapitalize="none"
              readOnly={!!draft.recipient} placeholder="粘贴对方的 32 位社区号"
              aria-invalid={invalid && !!recipient} onChange={event => setTo(event.target.value)} />
            {invalid && !!recipient && <span className="lm-field__error">
              {recipient === subject ? "不能给自己发私信" : "请输入完整的 32 位社区号"}
            </span>}
          </label>
        )}
        <label className="lm-field">
          <span className="lm-field__label">{label.field}</span>
          <textarea rows={draft.type === "post" ? 7 : 4} className="lm-textarea"
            maxLength={label.limit} value={text} disabled={busy} onChange={event => setText(event.target.value)} />
        </label>
        <div className="lm-row--between">
          <span className="lm-board__caption">
            {draft.type === "message" ? "请勿发送证件、住址等隐私信息" :
              draft.type === "report" ? "请简述问题，避免重复敏感信息" : "审核通过后公开"}
          </span>
          <span className="lm-meta">{text.length}/{label.limit}</span>
        </div>
        <Button block type="submit" loading={busy} icon={<IconSend size={18} />}
          disabled={!body || invalid || (draft.type === "post" && !title.trim())}>
          {label.action}
        </Button>
      </form>
    </Sheet>
  );
}
