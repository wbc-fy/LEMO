"use client";

import { businessApi } from "@/lib/edition/business";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { SkeletonRows } from "@/components/ui/States";
import { pb } from "@/lib/pocketbase";
import { timeoutSignal } from "@/lib/timeoutSignal";
import {
  tasks,
  states,
  events,
  actions,
  control,
  snapshot,
  hooks,
  type Snapshot,
  type Command,
} from "./automation";
import css from "./AutomationPanel.module.css";

const date = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const when = (n?: number | null) => (n ? date.format(n * 1000) : "—");
const num = (n?: number | null, unit = "") => (n == null ? "—" : n.toLocaleString("zh-CN") + unit);
const online = (v?: boolean) => (v === undefined ? "未知" : v ? "在线" : "离线");
const descriptions = {
  pause: "只暂停后续定时触发。正在执行的任务会继续，服务器重启后恢复调度。",
  resume: "恢复原有定时计划，系统可能立即补跑错过的任务。",
  run: "立即请求一轮采集，可能更新正式数据。仍会检查负载和任务锁。",
};

function warnings(d: Snapshot) {
  const list: string[] = [];
  if (d.webhook === false) list.push("磁盘告警未配置外部接收地址，目前仅记录在服务器上");
  if (d.errors) list.push("近 24 小时有 " + d.errors + " 份机审出错，请检查人工复核队列");
  if (d.failed) list.push("有 " + d.failed + " 个加工任务失败，可前往加工队列查看");
  if ((d.disk ?? 0) >= 85 || (d.free ?? Infinity) < 4096) list.push("磁盘空间紧张，请检查备份与缓存");
  if ([d.worker, d.green, d.watcher, d.sync].includes(false)) list.push("有常驻服务离线");
  if ([d.backup, d.oss].some((t) => t && d.at - t > 30 * 3600))
    list.push("数据库备份或 OSS 同步已超过 30 小时");
  if ([d.cpu, d.errors, d.pending, d.scanned, d.oss, d.backup, d.worker].some((v) => v == null))
    list.push("部分数据暂时无法读取，缺失项显示为 —");
  for (const t of d.tasks) {
    if (["failed", "unknown"].includes(t.state)) list.push(tasks[t.key][0] + " · " + states[t.state]);
    else if (t.problem)
      list.push(
        tasks[t.key][0] +
          " · " +
          when(t.problem.at) +
          " " +
          events[t.problem.result] +
          "，当前" +
          states[t.state],
      );
  }
  return list;
}

export default function AutomationPanel({ openJobs }: { openJobs: () => void }) {
  const [data, setData] = useState<Snapshot>();
  const [pending, setPending] = useState<Command>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const load = useCallback(async (cmd?: Command) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const request = async (action?: Command) => {
        const res = await fetch(businessApi("/api/admin/automation"), {
          method: action ? "POST" : "GET",
          cache: "no-store",
          signal: timeoutSignal(17000),
          headers: {
            Authorization: "Bearer " + pb().authStore.token,
            "X-Lemo-Automation": "1",
            "Content-Type": "application/json",
          },
          body: action ? JSON.stringify(action) : undefined,
        });
        if (res.status === 401 || res.status === 403) {
          setData(undefined);
          throw Error("请使用有效的管理员账号重新登录。");
        }
        if (res.status === 409)
          throw Error(
            (await res.json()).result === "window"
              ? "凌晨 3 至 6 点保留给自动任务，请稍后再试。"
              : "调度状态有变化或操作过于频繁，请刷新后再试。",
          );
        if (!res.ok) throw Error("无法连接自动化服务，请检查宿主机服务及挂载。");
        return res.json();
      };
      if (cmd) {
        setPending(undefined);
        await request(cmd);
        setNotice(tasks[cmd.key][0] + " · 已受理" + actions[cmd.action] + "请求，执行结果以运行记录为准。");
      }
      setData(snapshot.parse(await request()));
    } catch (e) {
      setError(
        e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message)
          ? e.message
          : "未能确认最新状态，请刷新核对。",
      );
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const issues = data ? warnings(data) : [];
  const market = data?.tasks.find((t) => t.key === "market");
  const quotes = data?.tasks.find((t) => t.key === "quotes");
  return (
    <div className={css.center}>
      <div className={css.line}>
        <span className="lm-meta">北京时间 · {data ? when(data.at) + " 快照" : "服务器状态"}</span>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setPending(undefined);
            void load();
          }}
        >
          刷新
        </Button>
      </div>
      {notice && <div role="status">{notice}</div>}
      {error && (
        <div className={css.warning} role="alert">
          {error}
          {data && " 以下为上次快照。"}
        </div>
      )}
      {!data && busy && <SkeletonRows count={4} />}
      {data && (
        <>
          {issues.length > 0 && (
            <section className={css.warning}>
              <strong>需要关注</strong>
              {issues.map((x) => (
                <div key={x}>{x}</div>
              ))}
            </section>
          )}
          <section className={css.card}>
            <h3>模型库与行情</h3>
            <div className={css.metrics}>
              {(
                [
                  ["今日新增", data.inserted],
                  ["待补资料", data.waiting],
                  ["可入库", data.ready],
                  ["行情索引", market?.index],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <b>{num(value)}</b>
                </div>
              ))}
            </div>
            <p>
              最近采价 {when(quotes?.last)} · 查询 {num(quotes?.checked)} 款，{num(quotes?.valid)} 款有效，共{" "}
              {num(quotes?.offers)} 条报价
            </p>
            <p>
              行情最近一轮 · 排队 {num(market?.queued)}，尝试 {num(market?.tried)}，待复核{" "}
              {num(market?.review)}
            </p>
            <p>近 7 天行情覆盖 {num(data.priced)} 款</p>
            <p>扩库队列 · {when(data.scanned)} 采样</p>
          </section>
          <section className={css.card}>
            <div className={css.line}>
              <h3>常驻服务</h3>
              <Button size="sm" variant="soft" onClick={openJobs}>
                加工队列
              </Button>
            </div>
            <p>
              3D 加工 {online(data.worker)} · 等待 {num(data.pending)}，加工中 {num(data.running)}，失败{" "}
              {num(data.failed)}
            </p>
            <p>
              图文审核 {online(data.green)} · 近 24 小时共 {num(data.reviewed)} 份，出错 {num(data.errors)} 份
            </p>
            <p>
              近一天最近 100 条审核日志 · 服务不可用 {num(data.outages)} 次
              {data.stage &&
                " · 最近失败环节为" +
                  { text: "文字检测", download: "图片读取", image: "图片检测" }[data.stage]}
            </p>
            <p>消息推送 · 有效订阅设备 {num(data.devices)} 台</p>
            <details>
              <summary>应用内定时任务 · {num(data.hooks?.length)}</summary>
              <p>实际执行取决于配置和待办数据。</p>
              <p>{data.hooks?.map((k) => (Object.hasOwn(hooks, k) ? hooks[k] : "其他任务")).join("、")}</p>
            </details>
          </section>
          <section className={css.card}>
            <div className={css.line}>
              <h3>资源与备份</h3>
              <span>磁盘监控 {online(data.watcher)}</span>
            </div>
            {(
              [
                ["CPU", data.cpu],
                ["内存", data.memory],
                ["磁盘", data.disk],
              ] as const
            ).map(([name, v]) => (
              <div className={css.gauge} key={name}>
                {name}
                <div>
                  <i style={{ width: Math.min(v ?? 0, 100) + "%" }} />
                </div>
                {num(v, "%")}
              </div>
            ))}
            <p>
              磁盘剩余 {data.free == null ? "—" : (data.free / 1024).toFixed(1) + " GiB"} · 最近自动备份{" "}
              {when(data.backup)}
            </p>
            <p>
              OSS 同步 {online(data.sync)} · 最近成功 {when(data.oss)}
            </p>
          </section>
          <section className={css.card}>
            <h3>任务调度</h3>
            <p>近 24 小时 · 每项最多 6 条记录</p>
            {data.tasks.map((t) => {
              const key = t.key;
              const selected = pending?.key === key ? pending : undefined;
              return (
                <article className={css.task} key={key}>
                  <div className={css.line}>
                    <strong>{tasks[key][0]}</strong>
                    <span className={css.badge} data-state={t.state}>
                      {states[t.state]}
                    </span>
                  </div>
                  <p>{tasks[key][1]}</p>
                  {key === "catalog" && t.rounds && (
                    <>
                      <p>近 24 小时执行成功率（不含暂缓）</p>
                      {([["深采", t.rounds.full], ["轻采", t.rounds.light]] as const).map(([label, r]) => {
                        const total = r.completed + r.failed;
                        return (
                          <p key={label}>
                            {label} · {total ? `${r.completed}/${total}（${Math.round(100 * r.completed / total)}%）` : "暂无记录"}
                          </p>
                        );
                      })}
                    </>
                  )}
                  <p>
                    上次 {when(t.last)} · 下次 {when(t.next)}
                  </p>
                  <details>
                    <summary>运行记录 · {t.events.length}</summary>
                    {t.events.length === 0 && <p>暂无可用记录</p>}
                    {t.events.map((e, i) => (
                      <p key={i}>
                        {when(e.at)}　{events[e.result]}
                      </p>
                    ))}
                  </details>
                  {t.state !== "unknown" && (
                    <div className={css.controls}>
                      {(["pause", "resume", "run"] as const).map((action) => {
                        const option = control.safeParse({ key, action });
                        if (
                          !option.success ||
                          (action === "resume") !== (t.state === "paused") ||
                          (action === "run" && t.state === "running")
                        )
                          return null;
                        return (
                          <Button
                            key={action}
                            size="sm"
                            variant="secondary"
                            disabled={busy || !!error}
                            onClick={() => setPending(option.data)}
                          >
                            {actions[action]}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                  {selected && (
                    <div className={css.confirm}>
                      <strong>
                        {actions[selected.action]} · {tasks[key][0]}
                      </strong>
                      <p>{descriptions[selected.action]}</p>
                      <div className={css.controls}>
                        <Button size="sm" variant="secondary" onClick={() => setPending(undefined)}>
                          取消
                        </Button>
                        <Button size="sm" disabled={busy || !!error} onClick={() => void load(selected)}>
                          确认{actions[selected.action]}
                        </Button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}
