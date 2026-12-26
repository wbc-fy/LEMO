import ComplianceReview, { conclusions } from "./ComplianceReview";
import DutyCenter, { dutyDetail } from "./DutyCenter";
import { useEffect, useState } from "react";
import { pb } from "@/lib/pocketbase";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import ChipRow from "@/components/ui/Chips";
import { confirmAction } from "@/components/ui/ActionDialog";
import { errText } from "./shared";
import { PublicQueue } from "./PublicQueue";
import { MediaReview } from "./MediaReview";

type Settings = { mode: string; night: boolean; start: number; end: number; media: boolean };
type Entry = {
  id: number;
  at: number;
  actor: string;
  action: string;
  scope: string;
  note: string;
  detail: string;
};
type Snapshot = {
  ai?: {
    mode: "off" | "manual" | "relaxed";
    month: string;
    texts: number;
    images: number;
    budget: number;
    cap: number;
    reserve: number;
    reserved: number;
    remaining: number;
    legacy: number;
  } | null;
  mode: string;
  settings: Settings;
  revision: number;
  items: Entry[];
  more: boolean;
};
// 万分之一元，保留单张图片的计价精度。
const yuan = (amount: number) => (amount / 10000).toFixed(4).replace(/0{1,2}$/, "");
function ReviewBudget({ ai }: Pick<Snapshot, "ai">) {
  if (!ai?.month) return null;
  return (
    <section aria-label="AI 审核用量" className="lm-admin-block lm-admin-budget lm-duty">
      <div className="lm-flow-row">
        <strong>AI 审核 · {ai.month}</strong>
        <span className="lm-meta">
          {ai.mode === "off" ? "已关闭" : ai.mode === "manual" ? "全天人工预审" : "宽松机审 · 存疑转人工"}
        </span>
      </div>
      <div className="lm-flow-row">
        <span>已审文字 {ai.texts} 次</span>
        <span>图片 {ai.images} 张</span>
      </div>
      <div className="lm-flow-row">
        <span>预计费用 {yuan(ai.reserved)} 元</span>
        <strong>剩余额度 {yuan(ai.remaining)} 元</strong>
      </div>
      <p className="lm-meta">
        预算 {yuan(ai.budget)} 元 · 预留 {yuan(ai.reserve)} 元 · 上限 {yuan(ai.cap)} 元
      </p>
      <details>
        <summary>计费规则</summary>
        <p className="lm-meta">
          按北京时间每月重置，余额不足转人工。用量只计已返回结果，预扣含中断和超时，实际费用以云账单为准。
          {ai.legacy > 0 && <>含旧版预扣 {yuan(ai.legacy)} 元，未分项统计。</>}
        </p>
      </details>
    </section>
  );
}
const modes: Record<string, string> = {
  normal: "正常",
  away: "无人值守",
  stop: "紧急停写",
  night: "夜间审核",
};
const actions: Record<string, string> = {
  aiReview: "机审转人工",
  configure: "调整值守",
  attest: "本人专项核查",
  inspect: "巡查",
  incident: "应急或演练",
  resolveDuty: "跟进办结",
  approve: "放行",
  return: "退回",
};
const clock = (minute: number) =>
  Number.isFinite(minute)
    ? String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0")
    : "";
const units = (count: number) => Array.from({ length: count }, (_, i) => String(i).padStart(2, "0"));
const hours = units(24);
const minutes = units(60);
const describe = (s: Settings) =>
  [
    modes[s.mode],
    s.night ? clock(s.start) + "–" + clock(s.end) : "夜审关",
    s.media ? "全天审图及附件" : "按时段审核",
  ].join(" · ");
function detail(row: Entry) {
  const data = JSON.parse(row.detail);
  if (row.action === "attest") return [conclusions[data.decision], ...(data.gaps || [])].join(" · ");
  if (row.action === "aiReview") return "请在对应队列人工核查";
  if (row.action === "messageReview") return "仅查看收件人举报的单条消息";
  if (row.action === "configure") return describe(data.before) + " → " + describe(data.after);
  if (row.action === "inspect") return modes[data.mode] + " · " + data.count + " 条 · " + dutyDetail(data);
  if (row.action === "incident" || row.action === "resolveDuty") return dutyDetail(data);
  return data.images + " 张图片" + (data.attachment ? " · 含模型附件" : "") + " · 版本 " + data.version;
}
function load(body: Record<string, unknown> = {}) {
  return pb().send<Snapshot>("/api/lemo/patrol", { method: "POST", body, requestKey: null });
}
type Part = {
  id: string;
  updated: string;
  title: string;
  intro: string;
  fitText: string;
  effectPhotos: string[];
  glbKey: string;
  processedKey: string;
  buyUrl: string;
  buyLabel: string;
};
export function PatrolControls() {
  const [state, setState] = useState<Snapshot>();
  const [s, set] = useState<Settings>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [parts, queue] = useState<Part[]>();
  const [page, go] = useState(1);
  const [more, hasMore] = useState(false);
  const [reason, why] = useState("");
  useEffect(() => {
    let live = true;
    load()
      .then((next) => {
        if (live) {
          setState(next);
          set(next.settings);
        }
      })
      .catch((e) => {
        if (live) fail(errText(e));
      });
    return () => {
      live = false;
    };
  }, []);
  async function run(body: Record<string, unknown> = {}) {
    lock(true);
    fail("");
    try {
      const next = await load(body.action === "refreshLog" ? {} : body);
      if (body.cursor) {
        setState((prev) => prev && { ...prev, ai: next.ai, items: prev.items.concat(next.items), more: next.more });
        return;
      }
      if (body.action === "refreshLog")
        setState((prev) => prev && { ...prev, ai: next.ai, items: next.items, more: next.more, mode: next.mode });
      else setState(next);
      if (!body.action || body.action === "configure") {
        set(next.settings);
        why("");
      }
    } catch (e) {
      fail(errText(e));
    } finally {
      lock(false);
    }
  }
  async function save() {
    if (!state || !s) return;
    const danger = [state.settings.mode, s.mode].includes("stop");
    if (
      !(await confirmAction(
        "确认调整值守",
        describe(state.settings) +
          " → " +
          describe(s) +
          (danger ? "。此操作涉及紧急停写，请核对。" : "。已待审内容仍需人工放行。"),
      ))
    )
      return;
    await run({
      action: "configure",
      settings: s,
      revision: state.revision,
      confirmed: danger,
      note: reason,
    });
  }
  async function open(p: number) {
    fail("");
    lock(true);
    try {
      const data = await pb()
        .collection("mod_parts")
        .getList<Part>(p, 5, { filter: "status='pending'", sort: "updated,id", requestKey: null });
      queue(data.items);
      go(p);
      hasMore(p < data.totalPages);
    } catch (e) {
      fail(errText(e));
    } finally {
      lock(false);
    }
  }
  return (
    <section
      className="lm-admin-patrol"
      aria-label="社区值守"
    >
      <div className="lm-admin-heading">
        <strong>当前值守 · {state ? modes[state.mode] : "读取中"}</strong>
        <Button size="sm" variant="soft" disabled={busy} onClick={() => void run()}>
          刷新状态
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <ComplianceReview onSaved={() => void run({ action: "refreshLog" })} />
      <DutyCenter onSaved={() => void run({ action: "refreshLog" })} />
      {s && state && (
        <>
          <section className="lm-admin-block lm-flow-tools">
            <h3>待审内容</h3>
            <PublicQueue onChange={() => void run()} />
            <p className="lm-meta">笔记在「稿件处置」审核。无法核验的文件请退回。</p>
            <Button variant="soft" disabled={busy} onClick={() => void open(1)}>
              查看待审改件与附件
            </Button>
            {parts?.length === 0 && <span>本页暂无待审改件</span>}
            {parts?.map((p) => (
              <article className="lm-col" key={p.id + p.updated}>
                <strong>{p.title}</strong>
                <p>{p.intro}</p>
                <p>{p.fitText}</p>
                <span>
                  {p.buyLabel} {p.buyUrl}
                </span>
                <MediaReview
                  kind="mod_parts"
                  id={p.id}
                  updated={p.updated}
                  title={p.title}
                  files={p.effectPhotos || []}
                  processed={!!p.processedKey}
                  attachment={[p.glbKey, p.processedKey].filter(Boolean).join(" / ")}
                  done={() => {
                    void open(1);
                    void run();
                  }}
                />
              </article>
            ))}
            {parts && (
              <div className="lm-flow-row">
                {page > 1 && (
                  <Button disabled={busy} variant="soft" onClick={() => void open(page - 1)}>
                    上一页
                  </Button>
                )}
                {more && (
                  <Button disabled={busy} variant="soft" onClick={() => void open(page + 1)}>
                    下一页
                  </Button>
                )}
              </div>
            )}
          </section>
          <ReviewBudget ai={state.ai} />
          <details className="lm-admin-block lm-duty">
            <summary>调整值守模式与夜审时间</summary>
            <div className="lm-flow-tools">
              <p className="lm-meta">
                无人值守和夜审期间暂停机审及自动放行，收到的稿件仍需人工复核。私信照常收发，仅核查被举报消息。紧急停写将暂停发布、放行、发私信、点赞和关注。
              </p>
              <ChipRow
                ariaLabel="值守模式"
                activeKey={s.mode}
                items={["normal", "away", "stop"].map((key) => ({ key, label: modes[key] }))}
                onChange={(mode) => set({ ...s, mode })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={s.night}
                  onChange={(e) => set({ ...s, night: e.target.checked })}
                />{" "}
                正常模式下按北京时间夜审（可跨日）
              </label>
              {s.night && (
                <div className="lm-flow-tools">
                  {(["start", "end"] as const).map(k => {
                    const label = k === "start" ? "开始" : "结束";
                    const [hour, minute] = clock(s[k]).split(":");
                    return (
                      <div key={k} className="lm-admin-night">
                        <span>{label}</span>
                        <ChoiceMenu label={label + "小时"} value={hour} options={hours}
                          onChange={next => set({ ...s, [k]: Number(next) * 60 + Number(minute) })} />
                        <span>:</span>
                        <ChoiceMenu label={label + "分钟"} value={minute} options={minutes}
                          onChange={next => set({ ...s, [k]: Number(hour) * 60 + Number(next) })} />
                      </div>
                    );
                  })}
                  {s.start === s.end && <p className="lm-field__error">开始和结束时间不能相同</p>}
                </div>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={s.media}
                  onChange={(e) => set({ ...s, media: e.target.checked })}
                />{" "}
                全天预审公开图片和改件附件
              </label>
              <input
                className="lm-input"
                maxLength={300}
                aria-label="调整原因"
                placeholder="调整原因（必填）"
                value={reason}
                onChange={(e) => why(e.target.value)}
              />
              <Button
                disabled={
                  busy ||
                  !reason.trim() ||
                  !Number.isInteger(s.start) ||
                  !Number.isInteger(s.end) ||
                  s.start === s.end
                }
                variant={s.mode === "stop" ? "danger" : "primary"}
                onClick={() => void save()}
              >
                保存值守设置
              </Button>
            </div>
          </details>
          <details className="lm-admin-block lm-duty">
            <summary>管理员巡查台账</summary>
            <div className="lm-col" style={{ gap: 10, paddingTop: 12 }}>
              {state.items.map((item) => (
                <article key={item.id}>
                  <strong>
                    {item.action === "messageReview" ? "私信核查" : actions[item.action]} · {item.scope}
                  </strong>
                  <p>{item.note}</p>
                  <div className="lm-meta">
                    {detail(item)}
                    <br />
                    {new Date(item.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} 北京时间 ·{" "}
                    {item.actor}
                  </div>
                </article>
              ))}
              {state.more && (
                <Button
                  disabled={busy}
                  variant="soft"
                  onClick={() => void run({ cursor: state.items.at(-1)?.id })}
                >
                  更早记录
                </Button>
              )}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
