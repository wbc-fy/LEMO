"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { useAuth } from "@/features/auth/useAuth";
import { pb } from "@/lib/pocketbase";

const kinds = [
  { value: "mod_parts", label: "改件" },
  { value: "posts", label: "广场作品" },
  { value: "owned_models", label: "公开展品" },
];
type Audit = { id: string; actor: string; action: string; note: string; reply: string; created: number };
type Item = {
  id: string;
  kind: string;
  target: string;
  state: string;
  reply: string;
  revision: number;
  hold: string;
  updated: number;
  work?: string;
  identity?: string;
  contact?: string;
  evidence?: string;
  counter?: string;
  snapshot?: string;
};
function Truth() {
  return (
    <label>
      <input type="checkbox" name="agree" required />{" "}
      我保证身份、陈述和证据真实准确，愿承担不实通知的责任，同意乐模为核验和转达处理所填资料。
    </label>
  );
}
function Center({ userId, admin }: { userId?: string; admin: boolean }) {
  const q = useSearchParams();
  const [kind, setKind] = useState(kinds.find((k) => k.value === q.get("kind"))?.value ?? "mod_parts");
  const [ticket, setTicket] = useState("");
  const [events, setEvents] = useState<Audit[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [queue, setQueue] = useState(false);
  async function send(action: string, form?: HTMLFormElement, item?: Item, start = 0) {
    if (busy) return;
    setBusy(true);
    setMsg("");
    const fields = new FormData(form);
    const body = {
      ...Object.fromEntries(fields),
      agree: fields.has("agree"),
      kind,
      action,
      admin,
      offset: start,
      id: item?.id,
      revision: item?.revision,
    };
    try {
      const result = await pb().send<{ ticket?: string; items?: Item[]; events?: Audit[] }>(
        "/api/lemo/copyright",
        { method: "POST", body, requestKey: null },
      );
      setEvents(result.events ?? []);
      setQueue(action === "list");
      setItems(result.items ?? []);
      setOffset(start);
      if (result.ticket) {
        setTicket(result.ticket);
        setMsg("已收到。请立即私下保存下方回执码，凭码查询，不要转发。");
        form?.reset();
      } else if (result.items) setMsg(result.items.length ? "查询成功" : "暂无记录，请检查回执或稍后再试。");
      else setMsg("已记录，请刷新列表查看最新状态。");
    } catch {
      setMsg("操作失败。请核对资料、权限或刷新状态后重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <TopBar title="版权保护" showBack backHref="/help" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720, overflowWrap: "anywhere" }}>
        <p className="lm-meta">
          无需登录即可投诉。请从作品详情进入以自动填写编号。材料仅供核验，管理员会向双方转达必要的争议事实和处理结果。请勿提交身份证号码、密码或无关个人信息。
        </p>
        <details open={!!q.get("target")}>
          <summary>提交版权投诉</summary>
          <form
            className="lm-auth__field lm-flow-wrap"
            onSubmit={(e) => {
              e.preventDefault();
              void send("submit", e.currentTarget);
            }}
          >
            <ChoiceMenu label="作品类型" options={kinds} value={kind} onChange={setKind} />
            <label>
              作品编号
              <input
                className="lm-input"
                name="target"
                required
                maxLength={150}
                defaultValue={q.get("target") ?? ""}
              />
            </label>
            {kind === "owned_models" && (
              <label>
                展品所有者编号
                <input
                  className="lm-input"
                  name="owner"
                  required
                  maxLength={30}
                  defaultValue={q.get("owner") ?? ""}
                />
              </label>
            )}
            <label>
              权利人或代理人姓名 / 单位
              <input className="lm-input" name="identity" required minLength={2} maxLength={100} />
            </label>
            <label>
              联系邮箱或电话
              <input className="lm-input" name="contact" required minLength={5} maxLength={150} />
            </label>
            <label>
              原作名称、链接及争议位置
              <textarea className="lm-textarea" name="work" required minLength={5} maxLength={500} />
            </label>
            <label>
              权属或代理依据、侵权说明及证据链接
              <textarea className="lm-textarea" name="evidence" required minLength={8} maxLength={1200} />
            </label>
            <Truth />
            <Button type="submit" disabled={busy}>
              提交通知
            </Button>
          </form>
        </details>
        <form
          className="lm-auth__field lm-flow-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            void send("lookup", e.currentTarget);
          }}
        >
          <label>
            私人回执码
            <input
              className="lm-input"
              name="ticket"
              autoComplete="off"
              required
              minLength={40}
              maxLength={40}
              value={ticket}
              onChange={(e) => setTicket(e.target.value)}
            />
          </label>
          <Button variant="soft" type="submit" disabled={busy}>
            查处理结果
          </Button>
        </form>
        {userId ? (
          <Button disabled={busy} onClick={() => void send("list")}>
            {admin ? "刷新版权处置队列" : "查看我收到的通知并申辩"}
          </Button>
        ) : (
          <p className="lm-meta">作者请登录后查看通知并申辩。</p>
        )}
        <p role="status">{msg}</p>
        {items.slice(0, 30).map((i) => (
          <article className="lm-panel lm-auth__field lm-flow-wrap" key={i.id + i.revision}>
            <h2 className="lm-section-title">
              {i.state} · {kinds.find((k) => k.value === i.kind)?.label}
            </h2>
            <p className="lm-meta">
              {i.target} · {new Date(i.updated).toLocaleString("zh-CN")} · {i.id}
            </p>
            {i.hold && <p>{i.hold === "hide" ? "已暂停展示" : "已暂停文件"}</p>}
            {i.reply && <p>{i.reply}</p>}
            {admin && queue && (
              <>
                <p>
                  {i.identity} · {i.contact}
                </p>
                <p>{i.work}</p>
                <p>{i.evidence}</p>
                {i.counter && <p>作者申辩 · {i.counter}</p>}
                <details>
                  <summary>受理时的作品与授权</summary>
                  {i.snapshot}
                </details>
                <details>
                  <summary>处置记录</summary>
                  {events
                    .filter((e) => e.id === i.id)
                    .map((e, index) => (
                      <p key={index}>
                        {new Date(e.created).toLocaleString("zh-CN")} · {e.actor} · {e.action} · {e.note} ·{" "}
                        {e.reply}
                      </p>
                    ))}
                </details>
              </>
            )}
            {queue && (
              <form
                className="lm-auth__field lm-flow-wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
                  if (button?.value) void send(button.value, e.currentTarget, i);
                }}
              >
                <label>
                  {admin ? "核验依据（内部）" : "本人身份、联系方式、不侵权理由和证据链接"}
                  <textarea name="note" required className="lm-textarea" minLength={5} maxLength={1200} />
                </label>
                {admin ? (
                  <>
                    <label>
                      转达双方的说明（含作品名称、争议事实和复核方式，请隐去隐私）
                      <textarea name="reply" required className="lm-textarea" minLength={5} maxLength={500} />
                    </label>
                    <Button type="submit" value="notify" disabled={busy}>
                      转达说明
                    </Button>
                    {i.kind === "mod_parts" && !i.hold && (
                      <Button type="submit" value="pause" disabled={busy}>
                        停发预览与下载
                      </Button>
                    )}
                    {i.hold !== "hide" && (
                      <Button type="submit" variant="danger" value="hide" disabled={busy}>
                        暂停展示
                      </Button>
                    )}
                    {i.hold ? (
                      <Button type="submit" value="restore" disabled={busy}>
                        解除限制（隐藏作品转待审，展品保持私密）
                      </Button>
                    ) : (
                      <Button type="submit" value="close" disabled={busy}>
                        结案
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <Truth />
                    <Button type="submit" disabled={busy || i.state === "待复核"} value="counter">
                      提交一次申辩
                    </Button>
                  </>
                )}
              </form>
            )}
          </article>
        ))}
        {queue && offset > 0 && (
          <Button disabled={busy} onClick={() => void send("list", undefined, undefined, offset - 30)}>
            上一页
          </Button>
        )}
        {queue && items.length > 30 && (
          <Button disabled={busy} onClick={() => void send("list", undefined, undefined, offset + 30)}>
            下一页
          </Button>
        )}
      </div>
    </>
  );
}
export default function CopyrightPage() {
  const { user } = useAuth();
  return (
    <Suspense>
      <Center key={user?.id ?? "guest"} userId={user?.id} admin={!!user?.isAdmin} />
    </Suspense>
  );
}
