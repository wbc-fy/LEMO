"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import Sheet from "@/components/ui/Sheet";
import { useAuth } from "@/features/auth/useAuth";
import { confirmedBody } from "@/lib/api/core/confirm";
import { apiConfig } from "@/lib/config";
import {
  isDemoSession,
  pb,
  persistedUserId,
  sessionUserId,
} from "@/lib/pocketbase";

const scopes = {
  profile: "账号资料",
  cabinet: "实体藏品",
  virtual: "虚拟藏品",
  collections: "收藏集摘要",
  interactions: "帖子收藏与点赞",
  posts: "笔记摘要",
  comments: "本人评论",
};
const ranges: Record<string, string> = { ...scopes, other: "其他个人信息" };
const kinds: Record<string, string> = {
  access: "查阅",
  copy: "复制",
  export: "导出",
  correct: "更正",
  delete: "删除",
};
const labels: Record<string, string> = {
  submit: "提交申请",
  pending: "待受理",
  reviewing: "核查中",
  supplement: "待补充",
  respond: "补充说明",
  withdrawn: "已撤回",
  withdraw: "撤回申请",
  completed: "已办结",
  declined: "不予办理",
};
const options = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }));
type Entry = {
  item: {
    id: string;
    owner: string;
    status: string;
    kind: string;
    scope: string;
    revision: number;
    created: number;
  };
  events: {
    actor?: string;
    action: string;
    message: string;
    internal?: string;
    created: number;
  }[];
};
type Queue = { page: number; more: boolean; items: Entry[] };
type Snapshot = {
  scope: string;
  records: Record<string, unknown>[];
  next: string;
};
type Task = { action: string; [key: string]: unknown };
type Ask = (label: string, body: Task) => void;

export default function PrivacyRequests({
  admin = false,
}: {
  admin?: boolean;
}) {
  const { user, ready, isLoggedIn } = useAuth();
  const [epoch, reset] = useState(0);
  const clear = useCallback(() => reset((n) => n + 1), []);
  useEffect(() => {
    const unsubscribe = pb().authStore.onChange(() => {
      if (user?.id !== sessionUserId()) clear();
    });
    window.addEventListener("pagehide", clear);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", clear);
    };
  }, [user?.id, clear]);
  if (!ready) return null;
  if (!user || !isLoggedIn || isDemoSession())
    return admin ? null : (
      <section>
        <Link href="/login?returnTo=/me/privacy/rights">请登录本人账号</Link>
        <Link href="/help#safety">无法登录？联系运营者</Link>
      </section>
    );
  return (
    <Workspace
      key={user.id + ":" + epoch}
      admin={admin}
      accountId={user.id}
      clear={clear}
    />
  );
}

function Workspace({
  admin,
  accountId,
  clear,
}: {
  admin: boolean;
  accountId: string;
  clear: () => void;
}) {
  const [queue, setQueue] = useState<Queue>();
  const [closed, setClosed] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [scope, setScope] = useState("profile");
  const [note, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState<{ label: string; body: Task }>();
  const [password, setPassword] = useState("");
  const [version, advance] = useState(0);
  const current = useRef<AbortController | null>(null);
  const same = () =>
    sessionUserId() === accountId && persistedUserId() === accountId;
  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!queue && !snapshot && !task) return;
    const timer = window.setTimeout(clear, 300000);
    return () => window.clearTimeout(timer);
  }, [queue, snapshot, task, clear]);
  const ask: Ask = (label, body) => {
    notify("");
    setPassword("");
    setTask({ label, body });
  };
  function dismiss() {
    setPassword("");
    setTask(undefined);
  }
  async function verify() {
    if (!task || !password || current.current) return;
    if (!same()) {
      clear();
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    const { body } = task;
    setBusy(true);
    setPassword("");
    try {
      const token = pb().authStore.token;
      const verified = await confirmedBody({ ...body, accountId, password }, "privacy", controller.signal);
      if (!same() || token !== pb().authStore.token || current.current !== controller) return;
      const response = await fetch(
        apiConfig.pbUrl + "/api/lemo/privacy" + (admin ? "/review" : ""),
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
          headers: {
            Authorization: pb().authStore.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(verified),
        },
      );
      const data = await response.json();
      if (!same() || current.current !== controller) return;
      if (!response.ok) {
        notify(
          response.status === 429
            ? "操作频繁，请稍后重试"
            : response.status === 403
              ? "身份核验未通过，请检查密码与权限"
              : response.status === 401
                ? "请重新登录"
                : response.status === 409
                  ? "申请已更新或已有同类申请，请刷新进度"
                  : response.status === 400
                    ? "请核对申请内容，勿填写完整联系方式、证件号或链接"
                    : "未能确认结果，请刷新进度",
        );
        return;
      }
      if (body.action === "snapshot") {
        setSnapshot(data);
        notify("仅在本页临时展示，请在私人设备上操作。");
      } else {
        setClosed(body.closed === true);
        setQueue(data);
        if (body.action !== "list") {
          advance((n) => n + 1);
          notify(task.label + "成功，记录已更新");
        } else notify("");
      }
      dismiss();
    } catch {
      notify("未能确认结果，请联网刷新进度，避免重复提交");
    } finally {
      clearTimeout(timer);
      current.current = null;
      setBusy(false);
    }
  }
  const list = (archive = false, page = 0) =>
    ask(admin ? "查看个人信息申请" : "查看申请进度", {
      action: "list",
      closed: archive,
      page,
    });
  return (
    <section
      className="lm-flow-tools"
      aria-label={admin ? "个人信息申请处理" : "个人信息管理"}
    >
      <h2 className="lm-section-title">
        {admin ? "个人信息申请处理" : "查阅与导出"}
      </h2>
      <p className="lm-meta">
        每次查询和办理需核验当前账号密码。结果仅在本页显示，约 5 分钟后清除。
      </p>
      {!admin && (
        <>
          <p className="lm-meta">
            每页最多 50
            条，复制和下载仅含本页。手机号只显示绑定状态，不含原始图片、私信、他人资料或安全凭据。更多范围请提交申请。
          </p>
          <ChoiceMenu
            label="查阅范围"
            options={options(scopes)}
            value={scope}
            onChange={(v) => {
              setScope(v);
              setSnapshot(undefined);
              notify("");
            }}
          />
          <Button
            onClick={() => ask("查阅本人资料", { action: "snapshot", scope })}
          >
            查阅本人资料
          </Button>
          {snapshot && (
            <Delivery data={snapshot} same={same} notify={notify} ask={ask} />
          )}
          <Application key={version} ask={ask} />
          <Link href="/me/edit">自行更正公开资料</Link>
          <Link href="/me/privacy/close">单独办理账号注销</Link>
        </>
      )}
      {admin && (
        <p className="lm-meta">
          核对申请人和范围，在对应管理入口实际办理后再登记结果。不得向用户发送导出文件、密码或他人资料。需保留或不能办理时请说明依据和复核方式。
        </p>
      )}
      <Button variant="soft" onClick={() => list()}>
        {admin ? "待办个人信息申请" : "查看申请进度"}
      </Button>
      {admin && (
        <Button variant="soft" onClick={() => list(true)}>
          个人信息结案记录
        </Button>
      )}
      {!task && note && (
        <p role="status" className="lm-flow-wrap">
          {note}
        </p>
      )}
      {queue && (
        <>
          <strong>
            {admin ? (closed ? "结案" : "待办") : "我的申请"} · 第{" "}
            {queue.page + 1} 页
          </strong>
          {!queue.items.length && <p className="lm-meta">暂无记录</p>}
          {queue.items.map((entry) => (
            <Case
              key={entry.item.id + ":" + entry.item.revision}
              entry={entry}
              admin={admin}
              ask={ask}
            />
          ))}
          {queue.page > 0 && (
            <Button variant="soft" onClick={() => list(closed, queue.page - 1)}>
              上一页
            </Button>
          )}
          {queue.more && (
            <Button variant="soft" onClick={() => list(closed, queue.page + 1)}>
              下一页
            </Button>
          )}
        </>
      )}
      {(queue || snapshot) && (
        <Button variant="secondary" onClick={clear}>
          清除本页资料
        </Button>
      )}
      {!admin && (
        <Link href="/help#safety">
          无法登录或对结果有异议？联系运营者申请复核
        </Link>
      )}
      <Sheet
        title="核验本人身份"
        open={!!task}
        onClose={() => {
          if (!busy) dismiss();
        }}
      >
        <div className="lm-flow-tools">
          <strong>{task?.label}</strong>
          <input
            className="lm-input"
            aria-label="当前账号密码"
            placeholder="请输入当前账号密码"
            type="password"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            disabled={busy}
            onChange={(e) => setPassword(e.target.value)}
          />
          {note && <p role="alert">{note}</p>}
          <Button
            disabled={!password}
            loading={busy}
            onClick={() => void verify()}
          >
            核验并继续
          </Button>
          <Button variant="soft" disabled={busy} onClick={dismiss}>
            取消
          </Button>
        </div>
      </Sheet>
    </section>
  );
}

function Delivery({
  data,
  same,
  notify,
  ask,
}: {
  data: Snapshot;
  same: () => boolean;
  notify: (s: string) => void;
  ask: Ask;
}) {
  const text = JSON.stringify(data.records, null, 2);
  const [result, setResult] = useState("");
  async function copy() {
    if (!same()) return;
    try {
      await navigator.clipboard.writeText(text);
      setResult("已复制，请及时清理剪贴板");
    } catch {
      setResult("无法自动复制，可在资料框内手动选择复制");
    }
  }
  function download() {
    if (!same()) return;
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/json;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "lemo-" + data.scope + "-" + Date.now() + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify(
      "已请求下载，请检查设备下载记录。若设备不支持，请使用网页版或申请协助。",
    );
  }
  return (
    <>
      <strong>
        {ranges[data.scope]} · 本页 {data.records.length} 条
      </strong>
      <textarea
        className="lm-textarea"
        rows={8}
        aria-label="本人资料内容"
        readOnly
        value={text}
      />
      <p className="lm-meta">
        资料为明文。清除页面不会删除下载文件或剪贴板副本，请妥善保管。
      </p>
      <Button variant="soft" onClick={() => void copy()}>
        复制本页资料
      </Button>
      <Button variant="soft" onClick={download}>
        下载本页 JSON
      </Button>
      {result && <p role="status">{result}</p>}
      {data.next && (
        <Button
          onClick={() =>
            ask("查阅下一页", {
              action: "snapshot",
              scope: data.scope,
              cursor: data.next,
            })
          }
        >
          查阅下一页
        </Button>
      )}
    </>
  );
}

function Application({ ask }: { ask: Ask }) {
  const [kind, setKind] = useState("access");
  const [scope, setScope] = useState("profile");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState("");
  return (
    <>
      <h2 className="lm-section-title">申请人工办理</h2>
      <p className="lm-meta">
        仅说明所涉字段、站内编号和希望如何处理。请勿填写密码、验证码、完整联系方式、证件或其他敏感信息。结案或撤回满
        200 天后定期清理。
      </p>
      <ChoiceMenu
        label="申请类型"
        options={options(kinds)}
        value={kind}
        onChange={(v) => {
          setKind(v);
          setConfirm("");
        }}
      />
      <ChoiceMenu
        label="涉及范围"
        options={options(ranges)}
        value={scope}
        onChange={setScope}
      />
      <textarea
        className="lm-textarea"
        aria-label="申请说明"
        placeholder="申请说明（4 至 500 字）"
        maxLength={500}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      {kind === "delete" && (
        <>
          <p className="lm-meta">
            提交后由管理员核查，不会自动删除数据或注销账号。依法需保留的信息可能无法立即删除。
          </p>
          <input
            className="lm-input"
            aria-label="删除确认"
            placeholder="输入“申请删除”确认"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </>
      )}
      <Button
        disabled={
          message.trim().length < 4 ||
          (kind === "delete" && confirm !== "申请删除")
        }
        onClick={() =>
          ask("提交" + kinds[kind] + "申请", {
            action: "submit",
            kind,
            scope,
            message,
            confirm,
          })
        }
      >
        提交个人信息申请
      </Button>
    </>
  );
}

function Case({
  entry,
  admin,
  ask,
}: {
  entry: Entry;
  admin: boolean;
  ask: Ask;
}) {
  const { item, events } = entry;
  const [message, setMessage] = useState("");
  const [internal, setInternal] = useState("");
  const [executed, setExecuted] = useState(false);
  const [decision, setDecision] = useState("supplement");
  const open = ["pending", "reviewing", "supplement"].includes(item.status);
  const action = admin
    ? item.status === "pending"
      ? "reviewing"
      : decision
    : "respond";
  const base = { id: item.id, revision: item.revision };
  const canWrite = admin
    ? item.status !== "supplement"
    : item.status === "supplement";
  return (
    <article className="lm-card lm-card--pad lm-flow-tools lm-flow-wrap">
      <strong>
        {kinds[item.kind]} · {ranges[item.scope]} · {labels[item.status]}
      </strong>
      <small>
        申请编号 {item.id}
        {admin && " · 账号 " + item.owner}
      </small>
      {events.map((e, i) => (
        <div key={i}>
          <small>
            {new Date(e.created).toLocaleString("zh-CN")} · {labels[e.action]}{" "}
            {admin && e.actor}
          </small>
          <p>{e.message}</p>
          {admin && e.internal && (
            <p className="lm-meta">内部记录 · {e.internal}</p>
          )}
        </div>
      ))}
      {open && canWrite && (
        <>
          {admin && item.status === "reviewing" && (
            <ChoiceMenu
              label="办理结果"
              options={options({
                supplement: "要求补充",
                completed: "已办结",
                declined: "不予办理",
              })}
              value={decision}
              onChange={(v) => {
                setDecision(v);
                setExecuted(false);
              }}
            />
          )}
          <textarea
            className="lm-textarea"
            aria-label={admin ? "给申请人的反馈" : "补充说明"}
            placeholder={
              admin
                ? "告知办理结果及理由（申请人可见）"
                : "补充必要信息，请勿提交敏感资料"
            }
            value={message}
            maxLength={500}
            onChange={(e) => setMessage(e.target.value)}
          />
          {admin && (
            <textarea
              className="lm-textarea"
              aria-label="内部处理依据"
              placeholder="内部处理依据（仅管理员可见）"
              maxLength={500}
              value={internal}
              onChange={(e) => setInternal(e.target.value)}
            />
          )}
          {action === "completed" && (
            <label>
              <input
                type="checkbox"
                checked={executed}
                onChange={(e) => setExecuted(e.target.checked)}
              />{" "}
              已实际办理并核实结果
            </label>
          )}
          <Button
            disabled={
              message.trim().length < 4 ||
              (admin && internal.trim().length < 4) ||
              (action === "completed" && !executed)
            }
            onClick={() =>
              ask("登记" + labels[action], {
                ...base,
                action,
                message,
                internal,
                executed,
              })
            }
          >
            {action === "reviewing"
              ? "受理申请"
              : admin
                ? "提交处理反馈"
                : "提交补充"}
          </Button>
        </>
      )}
      {open && !admin && (
        <Button
          variant="soft"
          onClick={() =>
            ask("撤回申请（不会撤销已执行的操作）", {
              ...base,
              action: "withdraw",
            })
          }
        >
          撤回申请
        </Button>
      )}
    </article>
  );
}
