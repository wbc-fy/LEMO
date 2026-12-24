"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useTouchPress } from "@/components/ui/useTouchPress";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { pb, persistedUserId, sessionUserId, logout, isDemoSession } from "@/lib/pocketbase";
import Button from "@/components/ui/Button";
import dynamic from "next/dynamic";
const Policies = dynamic(() => import("@/components/ui/Policies"));
const ChoiceMenu = dynamic(() => import("@/components/ui/ChoiceMenu"));

type Item = {
  ref: string;
  state: string;
  owner?: string;
  guardian?: string;
  max: number;
  cap: number;
  at?: number;
};
type View = {
  version: string;
  band: string;
  required: boolean;
  state?: string;
  ref?: string;
  used?: number;
  cap?: number;
  reason?: string;
  seconds?: number;
  code?: string;
  items?: Item[];
};
const center = "/me/privacy/youth";
function current(id: string) {
  return id === sessionUserId() && id === persistedUserId();
}
async function send(id: string, action: string, data: Record<string, unknown> = {}) {
  if (!current(id)) throw Error();
  const r = await pb().send<View>("/api/lemo/youth", {
    method: "POST",
    requestKey: null,
    cache: "no-store",
    redirect: "error",
    body: { ...data, accountId: id, action },
  });
  if (!current(id)) throw Error();
  return r;
}
function exit() {
  logout();
  window.location.replace("/login");
}
function Help() {
  return (
    <>
      <Link className="lm-list-item" href="/help#safety">
        网络欺凌举报、监护人投诉与申诉 →
      </Link>
      <p className="lm-meta">
        遇到骚扰，请先停止交流，保留时间、内容链接和必要截图，告诉可信赖的成年人。不要在举报中填写密码、配对码、住址或证件。
      </p>
      <Link href="/me/blocks">管理黑名单</Link>
      <Link href="/me/privacy/rights">个人信息申请与年龄更正</Link>
      <Link href="/me/privacy/close">注销账号</Link>
      <Button variant="secondary" onClick={exit}>
        退出登录
      </Button>
    </>
  );
}
const stack = { gap: 14, padding: "var(--lemo-space-4)", overflowWrap: "anywhere" as const };
const page = {
  ...stack,
  maxWidth: 560,
  width: "100%",
  margin: "auto",
  padding: "max(28px, env(safe-area-inset-top)) 18px 100px",
};
export function YouthBoundary({ children }: { children: ReactNode }) {
  useTouchPress();
  const path = usePathname();
  const [user, setUser] = useState("");
  const [view, setView] = useState<View>();
  const [failed, fail] = useState(false);
  const [round, retry] = useState(0);
  useEffect(() => {
    let seen: string | undefined,
      seq = 0;
    function sync(force = false) {
      const id = isDemoSession() ? "" : sessionUserId() || "";
      if (!force && seen === id) return;
      if (seen !== id) {
        setUser(id);
        setView(undefined);
      }
      seen = id;
      const n = ++seq;
      fail(false);
      if (id)
        void new Promise((resolve) => setTimeout(resolve, 0))
          .then(() => send(id, "status"))
          .then((r) => {
            if (n === seq) setView(r);
          })
          .catch(() => {
            if (n === seq) fail(true);
          });
    }
    const off = pb().authStore.onChange(() => sync());
    sync();
    function refresh() {
      if (!document.hidden) {
        sync(true);
      }
    }
    document.addEventListener("visibilitychange", refresh);
    function switched(event: StorageEvent) {
      if (event.key === "lemo.pb.auth" && sessionUserId() !== persistedUserId()) window.location.reload();
    }
    window.addEventListener("storage", switched);
    const tick = setInterval(refresh, 60000);
    return () => {
      seq++;
      off();
      window.removeEventListener("storage", switched);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [round]);
  if (!user || ["/help", "/me/blocks", "/me/privacy/rights", "/me/privacy/close", "/login"].includes(path))
    return children;
  if (failed)
    return (
      <main className="lm-col" style={page}>
        无法确认保护状态<Button onClick={() => retry((n) => n + 1)}>重新检查</Button>
        <Help />
      </main>
    );
  if (!view)
    return (
      <main role="status" style={page}>
        正在确认账号保护状态…
      </main>
    );
  if (path !== center && !view.required && (!view.band || view.band === "adult")) return children;
  return (
    <main className="lm-col" style={page}>
      <h1 className="lm-section-title">未成年人保护中心</h1>
      <Controls key={user + view.band} id={user} view={view} update={setView} />
      <Help />
    </main>
  );
}
function Studio({ id, view, update }: { id: string; view: View; update: (v: View) => void }) {
  const [playing, start] = useState(false),
    [ready, setReady] = useState(false);
  const [error, fail] = useState(false);
  const [lesson, choose] = useState(0);
  const lessons = [
    ["观察轮廓", "选一个手边的模型，从正面与侧面各画一次外轮廓。哪些特征让你一眼认出它？"],
    ["练习配色", "在纸上画三个色块，分别占六成、三成和一成。试试把最亮的颜色留给最小的色块。"],
    ["场景构图", "用纸盒作背景，试着把模型放在画面三分之一处。不要拍入人物、校服、门牌或定位信息。"],
  ];
  useEffect(() => {
    if (!playing) {
      setReady(false);
      return;
    }
    let live = true,
      timer: number;
    const stop = () => {
      live = false;
      clearTimeout(timer);
      start(false);
    };
    async function tick() {
      if (document.hidden) return stop();
      const at = performance.now();
      try {
        const r = await send(id, "minute");
        if (!live) return;
        update(r);
        const ms = (r.seconds || 0) * 1000 - (performance.now() - at);
        if (ms <= 0) return stop();
        setReady(true);
        timer = window.setTimeout(() => {
          start(false);
        }, ms);
      } catch {
        if (live) {
          fail(true);
          stop();
        }
      }
    }
    void tick();
    document.addEventListener("visibilitychange", stop);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", stop);
    };
  }, [id, playing, update]);
  return (
    <section className="lm-panel lm-col" style={stack}>
      <h2 className="lm-section-title">一分钟模型课</h2>
      <p>
        今日已用 {view.used} / {view.cap} 分钟 · 北京时间 22 点至次日 6 点休息。连续 30 分钟后需休息 10
        分钟。按开始的分钟计时。
      </p>
      {error && <p role="alert">无法核对时间，已暂停</p>}
      {view.reason ? (
        <p role="status">{view.reason}</p>
      ) : playing && ready ? (
        <>
          <strong>{lessons[lesson][0]}</strong>
          <p>{lessons[lesson][1]}</p>
          <Button variant="soft" onClick={() => start(false)}>
            休息一下
          </Button>
        </>
      ) : (
        <Button
          loading={playing}
          onClick={() => {
            fail(false);
            choose((view.used || 0) % lessons.length);
            start(true);
          }}
        >
          开始一分钟练习
        </Button>
      )}
    </section>
  );
}
function Controls({
  id,
  view,
  update,
  admin = false,
}: {
  id: string;
  view: View;
  update: (v: View) => void;
  admin?: boolean;
}) {
  const [password, pw] = useState(""),
    [code, input] = useState(""),
    [agree, check] = useState(false),
    [verified, verify] = useState(""),
    [band, pick] = useState("");
  const [items, list] = useState<Item[]>(),
    [msg, note] = useState(""),
    [invite, show] = useState(""),
    [busy, lock] = useState(false);
  const working = useRef(false);
  useEffect(() => {
    function clear() {
      if (document.hidden) {
        pw("");
        show("");
        input("");
        check(false);
        verify("");
        list(undefined);
      }
    }
    document.addEventListener("visibilitychange", clear);
    return () => document.removeEventListener("visibilitychange", clear);
  }, []);
  useEffect(() => {
    if (!invite) return;
    const t = setTimeout(() => show(""), 600000);
    return () => clearTimeout(t);
  }, [invite]);
  const adult = view.band === "adult",
    teen = ["14-15", "16-17"].includes(view.band);
  async function run(action: string, data: Record<string, unknown> = {}) {
    if (working.current) return;
    if (!password) {
      note("请先输入本人当前密码");
      return;
    }
    working.current = true;
    lock(true);
    note("");
    pw("");
    input("");
    verify("");
    check(false);
    show("");
    try {
      const r = await send(id, action, { ...data, password });
      list(r.items);
      show(r.code || "");
      if (!admin) update(action === "declare" || action === "invite" ? r : await send(id, "status"));
      note(
        r.items
          ? "共显示 " + r.items.length + " 项"
          : action === "consent"
            ? "已提交，等待独立核验。申请编号 " + r.ref
            : "已更新",
      );
    } catch {
      note("未能确认结果，请核对本人密码、绑定状态及申请有效期，刷新后再试。");
    } finally {
      working.current = false;
      lock(false);
    }
  }
  return (
    <>
      {teen && (
        <>
          <p>{view.band} 周岁 · 未成年人模式。关闭公开互动和私信，仅提供适龄练习。监护人可暂停或缩短时间。</p>
          {view.state === "active" ? (
            <Studio id={id} view={view} update={update} />
          ) : (
            <p role="status">
              {view.state === "pending"
                ? "监护人已同意，等待人工核验"
                : "请和监护人当面配对，核验完成前暂停使用。"}
            </p>
          )}
        </>
      )}
      {view.band === "child" ? (
        <p>未满 14 周岁暂不提供社区服务，请监护人协助处理账号与个人信息。</p>
      ) : (
        <section className="lm-col lm-panel" style={stack}>
          <h2 className="lm-section-title">
            {admin ? "监护关系核验" : adult ? "监护人管理" : teen ? "监护授权" : "确认年龄段"}
          </h2>
          <label>
            每次操作请重新输入本人密码
            <input
              className="lm-input"
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => pw(e.target.value)}
            />
          </label>
          {admin ? (
            <>
              <p>仅在独立核验双方身份和监护关系后通过。不得要求上传证件。每次显示最早 20 项。</p>
              <Button variant="soft" disabled={busy} onClick={() => run("queue")}>
                查看待核验申请
              </Button>
            </>
          ) : null}
          {teen && (
            <>
              {view.ref && <p>申请编号 {view.ref}</p>}
              {["none", "invite"].includes(view.state || "") && (
                <Button disabled={busy} onClick={() => run("invite")}>
                  生成一次性配对码
                </Button>
              )}
              {invite && view.state === "invite" && (
                <p>
                  仅向监护人当面出示，10 分钟有效，重新生成后旧码失效。<strong>{invite}</strong>
                </p>
              )}
              {view.ref && (
                <Button
                  disabled={busy}
                  variant="secondary"
                  onClick={() => run("withdraw", { ref: view.ref })}
                >
                  撤回申请并暂停使用
                </Button>
              )}
            </>
          )}
          {adult && !admin && (
            <>
              <Link href="/me/privacy">返回隐私与账号</Link>
              <Button variant="soft" disabled={busy} onClick={() => run("family")}>
                查看和调整我的授权
              </Button>
              <label>
                孩子当面出示的配对码
                <input
                  className="lm-input"
                  autoComplete="off"
                  value={code}
                  maxLength={24}
                  onChange={(e) => input(e.target.value.trim())}
                />
              </label>
              <Policies inline />
              <label>
                <input type="checkbox" checked={agree} onChange={(e) => check(e.target.checked)} />{" "}
                我是该用户的成年监护人，已阅读未成年人保护说明，同意为提供适龄练习、控制时长和处理安全问题使用年龄段、双方账号关联和用时记录。可随时撤回，撤回后停止练习。
              </label>
              <Button
                disabled={busy || !agree || code.length !== 24}
                onClick={() => run("consent", { code, consent: agree, version: view.version })}
              >
                同意并提交人工核验
              </Button>
            </>
          )}
          {items?.map((r) => (
            <article key={r.ref} className="lm-col" style={stack}>
              <strong>申请 {r.ref}</strong>
              {admin ? (
                <>
                  <p>
                    申请账号 {r.owner} · 监护账号 {r.guardian}
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={verified === r.ref}
                      onChange={(e) => verify(e.target.checked ? r.ref : "")}
                    />
                    已独立核实成年身份、双方账号归属和监护关系
                  </label>
                  <Button
                    disabled={busy || verified !== r.ref}
                    onClick={() => run("approve", { ref: r.ref, verified: true })}
                  >
                    核验通过
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => run("reject", { ref: r.ref })}>
                    不予通过
                  </Button>
                </>
              ) : (
                <>
                  {r.state === "active" ? (
                    <>
                      <p>每日上限 {r.cap} 分钟</p>
                      {[0, 15, 30, 60, 120]
                        .filter((n) => n <= r.max && n !== r.cap)
                        .map((minutes) => (
                          <Button
                            key={minutes}
                            variant="soft"
                            disabled={busy}
                            onClick={() => run("limit", { ref: r.ref, minutes })}
                          >
                            {minutes ? "调整为 " + minutes + " 分钟" : "暂停使用"}
                          </Button>
                        ))}
                    </>
                  ) : (
                    <p>等待核验</p>
                  )}
                  <Button variant="secondary" disabled={busy} onClick={() => run("withdraw", { ref: r.ref })}>
                    撤回监护同意
                  </Button>
                </>
              )}
            </article>
          ))}
          {!admin && !teen && (
            <details open={!adult}>
              <summary>{adult ? "更正本人年龄段" : "请选择本人年龄段"}</summary>
              <p>只记录年龄段。选为未成年人后不能自行改回成年，原有公开内容需另行申请处理。</p>
              <ChoiceMenu
                label="本人年龄段"
                value={band}
                onChange={pick}
                options={[
                  { value: "", label: "请选择年龄段" },
                  { value: "child", label: "未满 14 周岁" },
                  { value: "14-15", label: "14–15 周岁" },
                  { value: "16-17", label: "16–17 周岁" },
                  ...(!adult ? [{ value: "adult", label: "已满 18 周岁" }] : []),
                ]}
              />
              <Button disabled={busy || !band} onClick={() => run("declare", { band })}>
                确认本人年龄段
              </Button>
            </details>
          )}
          <span role="status">{msg}</span>
        </section>
      )}
    </>
  );
}
export function GuardianReview() {
  const id = sessionUserId();
  return id ? (
    <Controls key={id} id={id} admin view={{ band: "", version: "", required: false }} update={() => {}} />
  ) : null;
}
