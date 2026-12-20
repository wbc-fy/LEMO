"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import { pb } from "@/lib/pocketbase";

export function SafetyTickets() {
  const [detail, setDetail] = useState("");
  const [ticket, setTicket] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(query: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await pb().send<{ ticket?: string; reply?: string }>("/api/lemo/safety", {
        method: "POST", body: query ? { ticket: ticket.trim() } : { detail: detail.trim() },
      });
      if (result.ticket) {
        setDetail(""); setTicket(result.ticket);
        setMessage("已受理。请复制并妥善保存下方回执码，稍后凭码查询。");
      } else setMessage(result.reply ?? "请稍后查询");
    } catch (err) {
      setMessage((err as { status?: number }).status === 429 ? "请求频繁，请稍后重试" :
        query ? "查询失败，请核对回执码或稍后重试" : "提交失败，请稍后重试");
    } finally { setBusy(false); }
  }
  return <section className="lm-auth__field" id="safety">
    <h2 className="lm-section-title">投诉、举报与申诉</h2>
    <p className="lm-meta">请说明展柜、改件或评论的页面链接、作者和问题，申诉请写明账号及原因。请勿填写密码、验证码或证件号。结案后保留 185 天。</p>
    <textarea aria-label="问题说明" className="lm-textarea" placeholder="问题说明（8 至 800 字）" maxLength={800}
      disabled={busy} value={detail} onChange={e => setDetail(e.target.value)} />
    <Button variant="soft" disabled={busy || detail.trim().length < 8} onClick={() => void submit(false)}>提交给管理员</Button>
    <label className="lm-field__label" htmlFor="ticket">回执码（仅限本人保管）</label>
    <input id="ticket" className="lm-input" autoComplete="off" value={ticket} maxLength={32}
      onChange={e => { setTicket(e.target.value); setMessage(""); }} />
    <Button variant="soft" disabled={busy || ticket.trim().length !== 32} onClick={() => void submit(true)}>查询处理结果</Button>
    {message && <p role="status" className="lm-meta">{message}</p>}
  </section>;
}

type Item = { id: string; detail: string; created: number };
export function SafetyReview() {
  const [items, setItems] = useState<Item[]>();
  const [reply, setReply] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(id?: string) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const data = await pb().send<{items: Item[]}>("/api/lemo/safety/review", {
        method: "POST", body: id ? { id, reply: reply[id] } : {},
      });
      setItems(data.items);
    } catch { setError("操作失败，请刷新队列核对处理状态"); }
    finally { setBusy(false); }
  }
  return <section className="lm-auth__field">
    <Button variant="soft" loading={busy} onClick={() => void load()}>查看待处理投诉与申诉</Button>
    {items?.length === 0 && <p>暂无待处理投诉与申诉</p>}
    {items?.map(item => <div key={item.id} className="lm-auth__field">
      <time>{new Date(item.created).toLocaleString("zh-CN")}</time>
      <p style={{ overflowWrap: "anywhere" }}>{item.detail}</p>
      <textarea className="lm-textarea" aria-label="处理结果" placeholder="持回执码者可见，请勿披露个人信息" maxLength={500}
        value={reply[item.id] ?? ""} onChange={e => setReply({ ...reply, [item.id]: e.target.value })} />
      <Button disabled={busy || !reply[item.id]?.trim()} onClick={() => void load(item.id)}>回复并结案</Button>
    </div>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
