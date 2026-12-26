"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { pb, sessionUserId, persistedUserId } from "@/lib/pocketbase";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import type { AdminTarget } from "./adminHomeModel";
import { errText } from "./shared";

const labels: Record<string, string> = {
  minorPrivacy: "未成年人 · 隐私泄露",
  bullying: "未成年人 · 网络欺凌",
  minorContact: "未成年人 · 骚扰诱导",
  minorContent: "未成年人 · 不适宜内容",
  privacy: "个人信息",
  content: "内容违规",
  security: "系统安全",
  other: "其他风险",
};
const groups: Record<string, string> = {
  reports: "举报",
  tickets: "投诉与申诉",
  privacy: "个人信息申请",
  waiting: "等用户补充",
  posts: "笔记",
  parts: "改件",
  public: "评论、资料与展柜等",
  minors: "未成年人风险",
  guardian:"监护核验与未成年人求助",
  risks: "其他风险与应急",
  drills: "模拟演练",
};
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
type Item = { id: number; at: number; scope: string; note: string; detail: string };
type Summary = {
  day: string;
  now: number;
  checks: number;
  groups: { kind: string; total: number; late: number }[];
  open: Item[];
  more: boolean;
};
const time = (at: number) => new Date(at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });
export function dutyDetail(data: {
  category: string;
  caseId: string;
  outcome: string;
  drill: boolean;
  confirmed: boolean;
}) {
  if (!data.confirmed) return "旧版记录";
  if (data.outcome === "clear") return "本次未发现违规";
  return (data.drill ? "演练 · " : "") + labels[data.category] + " · " + data.caseId;
}
async function request<T>(body: Record<string, unknown>) {
  const accountId = sessionUserId();
  if (!accountId || persistedUserId() !== accountId) throw new Error("请重新登录");
  const result = await pb().send<T>("/api/lemo/patrol", {
    method: "POST",
    body: { ...body, accountId },
    requestKey: null,
    cache: "no-store",
    redirect: "error",
  });
  if (accountId !== sessionUserId() || accountId !== persistedUserId()) throw new Error("账号已切换");
  return result;
}
type Props = { onOpen?: (tab: AdminTarget) => void; onSaved?: () => void; active?: boolean; revision?: number };
export default function DutyCenter({ onOpen, onSaved, active = true, revision }: Props) {
  const [data, set] = useState<Summary>();
  const [cursor, page] = useState(0);
  const [error, fail] = useState("");
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const result = await request<Summary>({ action: "duty", cursor, brief: !!onOpen });
      if (n === seq.current) {
        set(result);
        fail("");
      }
    } catch {
      if (n === seq.current) {
        set(undefined);
        fail("履职提醒暂不可用，请刷新重试");
      }
    }
  }, [cursor, onOpen]);
  useEffect(() => {
    if (!active) return;
    void refresh();
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const timer = setInterval(update, 60000);
    if (!onOpen) document.addEventListener("visibilitychange", update);
    return () => {
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, active, revision, onOpen]);
  const alerts = data?.groups.filter((g) => g.total > 0 && g.kind !== "drills") ?? [];
  const sum = alerts.reduce((s, g) => s + g.total, 0),
    late = alerts.reduce((s, g) => s + g.late, 0);
  const drills = data?.groups.find(g => g.kind === "drills")?.total ?? 0;
  if (onOpen) {
    return (
      <section className="lm-admin-block lm-duty" aria-label="日常履职中心">
        <div className="lm-admin-heading">
          <h2>日常履职</h2>
          <Button variant="soft" onClick={() => onOpen("patrol")}>巡查与应急登记</Button>
        </div>
        <div className="lm-duty__summary" role="status">
          <strong>{data ? (data.checks ? "已确认巡查 " + data.checks + " 次" : "今日尚未确认巡查") : error || "正在核对待办…"}</strong>
          {data && <span>待跟进 {sum}　<b data-alert={late > 0}>超时 {late}</b></span>}
        </div>
        <details className="lm-admin-disclosure">
          <summary>待办明细</summary>
          {alerts.map(g => (
            <p className="lm-duty__queue" key={g.kind}>
              <span>{groups[g.kind] ?? g.kind} · {g.total}</span>
              <b data-alert={g.late > 0}>超时 {g.late}</b>
            </p>
          ))}
          <p className="lm-admin-caption">风险与应急 1 小时提醒，其余 24 小时。待补充不计时，演练单列。</p>
        </details>
        <p className="lm-admin-caption">{data && "北京时间 " + time(data.now)}</p>
      </section>
    );
  }
  return (
    <section
      aria-label="日常履职中心"
      className="lm-admin-block lm-duty lm-flow-tools"
    >
      <div className="lm-flow-row">
        <strong>日常履职中心</strong>
        <Button size="sm" variant="soft" onClick={() => void refresh()}>
          刷新提醒
        </Button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>正在核对待办…</p>
      ) : (
        <>
          <div role="status">
            <strong>{data.checks ? "今日已确认巡查 " + data.checks + " 次" : "今日尚未确认巡查"}</strong> ·
            待跟进 {sum} · 超时 {late}
          </div>
          <small className="lm-meta">北京时间 {time(data.now)} · 每分钟更新</small>
          {alerts.length > 0 && (
            <div className="lm-flow-tools">
              {alerts.map((g) => (
                <div key={g.kind} className="lm-flow-row">
                  <span>
                    {groups[g.kind]} · {g.total}
                  </span>
                  <strong>{g.late ? "超时 " + g.late : "未超时"}</strong>
                </div>
              ))}
            </div>
          )}
          {drills > 0 && <p>未结演练 {drills}</p>}
          {data.open.map((item) => (
            <Pending
              key={data.day + ":" + item.id}
              item={item}
              data={data}
              saved={() => {
                page(0);
                void refresh();
                onSaved?.();
              }}
            />
          ))}
          {cursor > 0 && (
            <Button variant="soft" onClick={() => page(0)}>
              返回最早事项
            </Button>
          )}
          {data.more && (
            <Button variant="soft" onClick={() => page(data.open.at(-1)!.id)}>
              下一批事项
            </Button>
          )}
          <Register
            key={data.day}
            day={data.day}
            saved={() => {
              page(0);
              void refresh();
              onSaved?.();
            }}
          />
          <ExportDay key={"export" + data.day} day={data.day} />
        </>
      )}
    </section>
  );
}
type Saved = { saved: () => void };
function Confirm({ value, set, label }: { value: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <label>
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} /> {label}
    </label>
  );
}
function Register({ day, saved }: Saved & { day: string }) {
  const [type, choose] = useState("inspect"),
    [scope, range] = useState(""),
    [note, write] = useState(""),
    [count, total] = useState(""),
    [result, select] = useState(""),
    [category, mark] = useState(""),
    [confirmed, check] = useState(false),
    [busy, lock] = useState(false),
    [message, notify] = useState("");
  const inspect = type === "inspect",
    risk = !inspect || result === "risk";
  async function submit() {
    lock(true);
    notify("");
    try {
      await request({
        action: inspect ? "inspect" : "incident",
        day,
        scope,
        note,
        count: Number(count),
        outcome: result,
        category,
        confirmed,
        drill: type === "drill",
      });
      range("");
      write("");
      total("");
      select("");
      mark("");
      notify(inspect ? "已登记本人巡查" : "已加入未结事项");
      saved();
    } catch (e) {
      notify(errText(e));
    } finally {
      lock(false);
      check(false);
    }
  }
  return (
    <details>
      <summary>巡查与应急登记</summary>
      <fieldset
        className="lm-flow-tools"
        style={{ border: 0, minWidth: 0, padding: 0 }}
        disabled={busy}
        onChange={() => {
          notify("");
        }}
      >
        <ChoiceMenu
          label="登记类型"
          options={options({ inspect: "本人巡查", incident: "应急事件", drill: "模拟演练" })}
          value={type}
          onChange={(v) => {
            choose(v);
            check(false);
            notify("");
            select("");
            mark("");
            write("");
            range("");
            total("");
          }}
        />
        <input
          className="lm-input"
          aria-label={inspect ? "巡查范围" : "事件范围"}
          placeholder={inspect ? "巡查范围，如公开作品" : "事件范围或内部编号"}
          value={scope}
          maxLength={80}
          onChange={(e) => {
            range(e.target.value);
            check(false);
          }}
        />
        {inspect && (
          <>
            <input
              className="lm-input"
              aria-label="检查条数"
              placeholder="实际检查条数，空队列填 0"
              inputMode="numeric"
              maxLength={6}
              value={count}
              onChange={(e) => {
                total(e.target.value);
                check(false);
              }}
            />
            <ChoiceMenu
              label="巡查结论"
              options={options({ "": "请选择巡查结论", clear: "本次未发现违规", risk: "发现风险，加入待办" })}
              value={result}
              onChange={(v) => {
                select(v);
                check(false);
              }}
            />
          </>
        )}
        {risk && (
          <ChoiceMenu
            label="风险分类"
            options={options({ "": "请选择风险分类", ...labels })}
            value={category}
            onChange={(v) => {
              mark(v);
              check(false);
            }}
          />
        )}
        <textarea
          className="lm-textarea"
          aria-label="发现与处置"
          placeholder="发现、处置及后续安排"
          maxLength={300}
          value={note}
          onChange={(e) => {
            write(e.target.value);
            check(false);
          }}
        />
        <small>勿填联系方式、未成年人姓名或消息原文。登记不会自动处置或报送。</small>
        <Confirm
          label={
            inspect
              ? "我已亲自巡查并确认以上结论"
              : type === "drill"
                ? "确认仅为模拟演练"
                : "我已核实真实事件"
          }
          value={confirmed}
          set={check}
        />
        <Button
          disabled={
            busy ||
            !scope.trim() ||
            !note.trim() ||
            !confirmed ||
            (risk && !category) ||
            (inspect &&
              (!result || !/^\d{1,6}$/.test(count) || Number(count) > 100000 || (risk && !Number(count))))
          }
          onClick={() => void submit()}
        >
          {inspect ? "登记巡查" : type === "drill" ? "登记演练" : "登记应急事件"}
        </Button>
        {message && <p role="status">{message}</p>}
      </fieldset>
    </details>
  );
}
function Pending({ item, data, saved }: Saved & { item: Item; data: Summary }) {
  const info = JSON.parse(item.detail);
  const [note, write] = useState(""),
    [confirmed, check] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  async function finish() {
    lock(true);
    try {
      await request({ action: "resolveDuty", caseId: info.caseId, confirmed, day: data.day, note });
      saved();
    } catch (e) {
      fail(errText(e));
    } finally {
      lock(false);
      check(false);
    }
  }
  return (
    <details>
      <summary>
        {info.drill ? "演练" : data.now - item.at >= 3600000 ? "超时" : "待跟进"} · {labels[info.category]} ·{" "}
        {item.scope}
      </summary>
      <div className="lm-flow-tools">
        <small>
          {time(item.at)} · {info.caseId}
        </small>
        <p>{item.note}</p>
        <textarea
          aria-label="办理结果"
          className="lm-textarea"
          placeholder="核查、处理和恢复情况（脱敏）"
          value={note}
          maxLength={300}
          onChange={(e) => {
            write(e.target.value);
            check(false);
          }}
        />
        <Confirm value={confirmed} set={check} label="本人确认已完成跟进" />
        <Button disabled={!note.trim() || !confirmed || busy} onClick={() => void finish()}>
          登记办结
        </Button>
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
function ExportDay({ day }: { day: string }) {
  const [date, set] = useState(day),
    [password, enter] = useState(""),
    [message, notify] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    if (!password) return;
    const timer = setTimeout(() => enter(""), 60000);
    const hide = () => {
      if (document.hidden) enter("");
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [password]);
  const dateTime = Date.parse(date + "T00:00:00Z");
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= day && Number.isFinite(dateTime)
    && new Date(dateTime).toISOString().slice(0, 10) === date;
  async function download() {
    lock(true);
    enter("");
    notify("");
    try {
      const output = await request<{ items: unknown[] }>({ action: "exportDuty", day: date, password });
      if (!output.items.length) {
        notify("当日无本人确认的履职记录");
        return;
      }
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(output, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "lemo-duty-" + date + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify("已请求下载 " + output.items.length + " 条，请核对下载记录");
    } catch {
      notify("未能导出，请核对日期、密码和权限，或稍后重试");
    } finally {
      lock(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) enter("");
      }}
    >
      <summary>导出履职记录</summary>
      <div className="lm-flow-tools">
        <p>
          按北京时间导出当日全体管理员的履职记录。含账号编号和摘要，请妥善保管。
        </p>
        <input
          aria-label="履职日期"
          placeholder="履职日期 YYYY-MM-DD"
          className="lm-input"
          maxLength={10}
          aria-invalid={!validDate}
          value={date}
          disabled={busy}
          onChange={(e) => set(e.target.value)}
        />
        {!validDate && <span className="lm-field__error">请填写不晚于今天的有效日期，如 {day}</span>}
        <input
          aria-label="导出核验密码"
          type="password"
          autoComplete="current-password"
          className="lm-input"
          placeholder="管理员当前密码"
          disabled={busy}
          value={password}
          onChange={(e) => enter(e.target.value)}
        />
        <Button disabled={busy || !password || !validDate} onClick={() => void download()}>
          核验并下载 JSON
        </Button>
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}
