"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { sessionUserId, logout, youthRequest as send, type YouthItem as Item, type YouthView as View } from "@/lib/pocketbase";
import { useRouter } from "next/navigation";
import type { AgeProps } from "@/components/ui/MainShell";
import Sheet from "@/components/ui/Sheet";
import BrandMark from "@/components/ui/BrandMark";
import { navigateFromLayer } from "@/components/ui/useBackLayer";
import { IconClose, IconChevronRight, IconBook, IconTools, IconPalette, IconMechArm, IconCamera, IconLandscape } from "@/components/ui/Icons";
import Button from "@/components/ui/Button";
import dynamic from "next/dynamic";
const Policies = dynamic(() => import("@/components/ui/Policies"));
const ChoiceMenu = dynamic(() => import("@/components/ui/ChoiceMenu"));

function exit() {
  logout();
  window.location.replace("/login");
}
function Help() {
  return (
    <>
      <Link className="lm-list-item" href="/help#safety">
        帮助中心与举报申诉 →
      </Link>
      <p className="lm-meta">
        遇到骚扰请保留证据，告诉可信赖的成年人。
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
function AgeChoice({ id, update, onMinor }: Pick<AgeProps, "id" | "update"> & { onMinor: () => void }) {
  const [busy, lock] = useState(false);
  const [failed, fail] = useState(false);
  const working = useRef(false);
  async function confirmAdult() {
    if (working.current) return;
    working.current = true;
    lock(true);
    fail(false);
    try {
      update(await send(id, "declare", { band: "adult" }));
    } catch {
      fail(true);
    } finally {
      working.current = false;
      lock(false);
    }
  }
  return (
    <>
      <div className="lm-row" style={{ flexWrap: "wrap" }}>
        <Button type="button" style={{ flex: "1 0 auto" }} loading={busy} onClick={confirmAdult}>
          我已满 18 周岁
        </Button>
        <Button type="button" style={{ flex: "1 0 auto" }} variant="secondary" disabled={busy} onClick={onMinor}>
          未满 18 周岁
        </Button>
      </div>
      {failed && <p role="alert">确认失败，请重试</p>}
    </>
  );
}

/** 只在首次登录出现。关闭后仍停在安全页，可重新打开或退出。 */
export function FirstAge({ id, update }: AgeProps) {
  const [open, show] = useState(true);
  const [minor, choose] = useState(false);
  const [busy, lock] = useState("");
  const [failed, fail] = useState(false);
  const pending = useRef(false);
  const back = () => { if (!pending.current) { choose(false); fail(false); } };
  const close = () => { if (!pending.current) { back(); show(false); } };
  async function confirm(band: string) {
    if (pending.current) return;
    pending.current = true;
    lock(band);
    fail(false);
    try {
      update(await send(id, "declare", { band }));
    } catch {
      fail(true);
    } finally {
      pending.current = false;
      lock("");
    }
  }
  const choices = minor
    ? [["14-15", "14–15 周岁"], ["16-17", "16–17 周岁"], ["child", "未满 14 周岁"]]
    : [["adult", "我已满 18 周岁"], ["teen", "我未成年"]];
  return (
    <main className="lm-col lm-age-welcome">
      <div className="lm-auth__brand"><BrandMark size={64} /></div>
      <h1 className="lm-section-title">欢迎来到乐模</h1>
      {!open && <>
        <Button onClick={() => show(true)}>确认年龄</Button>
        <Button variant="soft" onClick={exit}>退出登录</Button>
      </>}
      <Sheet open={open} title={minor ? "选择年龄段" : "请确认年龄"} className="lm-age-sheet"
        onClose={close} onStepBack={minor ? back : undefined}
        headerExtra={minor && <Button variant="soft" disabled={!!busy} onClick={back}>返回</Button>}>
        <div className="lm-col lm-col--loose">
          <p className="lm-meta">{minor ? "未满 14 周岁暂不开放社区服务" : "未成年用户只看适龄内容"}</p>
          {choices.map(([value, label]) => (
            <Button key={value} block variant={value === "adult" ? "primary" : "secondary"}
              loading={busy === value} disabled={!!busy}
              onClick={() => value === "teen" ? choose(true) : void confirm(value)}>{label}</Button>
          ))}
          {failed && <p role="alert">确认失败，请重试</p>}
        </div>
      </Sheet>
    </main>
  );
}

type Step = "guardian" | "band";
export function AgeSheet({
  id, view, update, close, initialStep, restore,
}: AgeProps & { close: () => void; initialStep?: Step; restore?: () => void }) {
  const [step, show] = useState<Step | undefined>(initialStep);
  const router = useRouter();
  const adult = view.band === "adult";
  const bandTitle = adult ? "更正年龄段" : "未满 18 周岁";
  const title = step === "guardian" ? "家庭管理" : step ? bandTitle : "年龄声明";
  const back = step && !initialStep ? () => show(undefined) : undefined;
  const done = (next: View) => {
    update(next);
    if (next.band !== view.band) close();
  };
  return (
    <Sheet open title={title} onClose={close} onStepBack={back} returnFocus={restore}
      className="lm-age-sheet"
      headerExtra={back && <Button variant="soft" onClick={back}>返回</Button>}>
      {step ? (
        <Controls key={step} id={id} view={view} update={done} step={step} />
      ) : (
        <div className="lm-col">
          {adult ? (
            <>
              <div className="lm-row--between lm-age-status">
                <span className="lm-meta">当前年龄段</span><strong role="status">已满 18 周岁</strong>
              </div>
              <button type="button" className="lm-list-item" onClick={() => show("band")}>
                <span className="lm-list-item__main">更正年龄段</span><IconChevronRight size={16} />
              </button>
            </>
          ) : (
            <>
              <p className="lm-meta">请如实确认年龄</p>
              <AgeChoice id={id} update={done} onMinor={() => show("band")} />
            </>
          )}
          <button type="button" className="lm-list-item" onClick={() => navigateFromLayer("/help#safety", router)}>
            <span className="lm-list-item__main">帮助与申诉</span><IconChevronRight size={16} />
          </button>
        </div>
      )}
    </Sheet>
  );
}

export function AgeReminder(props: AgeProps) {
  const [hidden, hide] = useState(false);
  const [minor, show] = useState(false);
  if (hidden) return null;
  return (
    <aside className="lm-page lm-col" style={{ maxWidth: 560 }}>
      <div className="lm-row--between">
        <strong>公开互动前，请确认年龄</strong>
        <button type="button" className="lm-icon-btn" aria-label="暂不确认" onClick={() => hide(true)}>
          <IconClose size={18} />
        </button>
      </div>
      <AgeChoice id={props.id} update={props.update} onMinor={() => show(true)} />
      {minor && <AgeSheet {...props} initialStep="band" close={() => show(false)} />}
    </aside>
  );
}

export function Protection({
  user,
  view,
  update,
  retry,
}: {
  user: string;
  view?: View;
  update: (v: View) => void;
  retry: () => void;
}) {
  return (
    <main className="lm-col" style={page}>
      <h1 className="lm-section-title">{view && ["14-15", "16-17"].includes(view.band) ? "适龄推荐" : "未成年人保护中心"}</h1>
      {view ? (
        view.band === "child" ? <p>未满 14 周岁暂不提供社区服务，请监护人协助处理账号。</p> :
          <Studio key={user + view.band} id={user} view={view} update={update} />
      ) : (
        <>
          无法确认保护状态<Button onClick={retry}>重新检查</Button>
        </>
      )}
      <Help />
    </main>
  );
}
// 常驻教程离线可用。社区摘要由服务端按可阅读时间和内容范围选取。
const guides = [
  {
    icon: IconBook, title: "看懂说明书上的零件号", category: "拼装",
    paragraphs: [
      "看到 A12，先找边框上标着 A 的板件，再沿着框架找数字 12。数字一般在零件旁的小方牌上。",
      "遇到左右对称的零件，把说明书上的卡口方向和实物对一遍。轮廓一样，定位孔也可能相反。",
      "先在图上找齐这一步的所有零件，完成后再看下一格。标了 ×2 的步骤要做两份。",
    ],
  },
  {
    icon: IconTools, title: "让左右装甲对齐", category: "拼装",
    paragraphs: [
      "把两边的装甲并排放在桌面上，让朝前的一端都指向自己。先比较边缘的斜面，再看内侧的定位柱。",
      "试着轻轻合上两片。只要一边翘起，就退回来检查零件方向和顺序，别用力压。",
      "对着说明书的正视图，比较肩甲或裙甲两侧的高度。先调关节角度，再判断是不是装反了。",
    ],
  },
  {
    icon: IconPalette, title: "给机甲选三种颜色", category: "配色",
    paragraphs: [
      "在纸上画十个小格。六格画主色，三格画辅助色，最后一格留给点缀色。",
      "试试浅灰外甲、深蓝关节和一小块橙色胸甲。把橙色移到头部，看看视线会不会跟着走。",
      "把纸放远一点。如果细节混在一起，先拉开主色和辅助色的明暗，再考虑增加颜色。",
    ],
  },
  {
    icon: IconMechArm, title: "摆出自然的站姿", category: "造型",
    paragraphs: [
      "双脚打开到肩宽，脚底贴平桌面，再让脚尖稍微朝外。背包较重时，先用原配支架托住。",
      "让一只脚向前半步，胸口稍向另一侧转。手肘微弯，手和腰部之间留一点空隙。",
      "从侧面观察，头部、腰部和支撑脚大致在同一条线上时，站姿通常更稳。",
    ],
  },
  {
    icon: IconCamera, title: "一张白纸拍出干净背景", category: "摄影",
    paragraphs: [
      "将白纸一端靠墙，另一端平铺在桌面上。弯曲处不要压出折痕，让地面自然过渡到背景。",
      "把模型移到纸的前半段，让窗边的光从一侧照过来。在另一侧竖一张白纸，暗部就会亮一些。",
      "把镜头降到模型胸口的高度，对焦在脸部。拍前检查边缘和反光里有没有人脸或个人信息。",
    ],
  },
  {
    icon: IconLandscape, title: "用前后景表现比例", category: "场景",
    paragraphs: [
      "用纸盒搭一堵矮墙，放在模型的斜前方。先让墙高到脚踝，再试试到膝盖，比较两张画面。",
      "把远处的纸盒换小一点，移近的纸盒换大一点。低机位拍摄时，前后的距离会更明显。",
      "让墙角避开头部和手臂的轮廓。缩小画面后，仍能一眼看出模型的动作就够了。",
    ],
  },
];

function Studio({ id, view, update }: AgeProps) {
  type Reading = Pick<typeof guides[number], "title" | "paragraphs">;
  const [lesson, choose] = useState<Reading>();
  const [feed, setFeed] = useState<View["feed"]>();
  const [error, fail] = useState(false);
  const [round, retry] = useState(0);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const paused = !!view.reason;
  useEffect(() => {
    if (paused) return;
    let generation = 0;
    let timer: number | undefined;
    const stop = () => {
      generation++;
      clearTimeout(timer);
      choose(undefined);
      setFeed(undefined);
    };
    async function tick() {
      if (document.hidden) return stop();
      const n = ++generation;
      const at = performance.now();
      try {
        const r = await send(id, "discover");
        if (n !== generation) return;
        const { feed: items, ...next } = r;
        update(next);
        const ms = (r.seconds || 0) * 1000 - (performance.now() - at);
        if (ms <= 0) return stop();
        setFeed(items ?? []);
        fail(false);
        timer = window.setTimeout(() => {
          setFeed(undefined);
          void tick();
        }, ms);
      } catch {
        if (n === generation) {
          fail(true);
          stop();
        }
      }
    }
    void tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      generation++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [id, paused, round, update]);

  function list(rows: typeof guides) {
    return (
      <div className="lm-panel">
        {rows.map(({ icon: Icon, title, category, paragraphs }, i) => (
          <button type="button" className="lm-list-item" key={i + title} aria-haspopup="dialog"
            disabled={paused || !feed || !!lesson} onClick={e => {
              trigger.current = e.currentTarget;
              choose({ title, paragraphs });
            }}>
            <span className="lm-list-item__icon"><Icon size={21} /></span>
            <span className="lm-list-item__main lm-col">
              <span className="lm-meta">{category}</span>
              <strong>{title}</strong>
            </span>
            <IconChevronRight size={16} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="lm-row--between">
        <span className="lm-meta">{view.band} 周岁 · 未成年人模式</span>
        <span className="lm-meta">今日 {view.used} / {view.cap} 分钟</span>
      </div>
      {error && <Button variant="soft" onClick={() => { fail(false); retry(n => n + 1); }}>重新加载</Button>}
      {view.reason && <p role="status">{view.reason}</p>}
      {!paused && !!feed?.length && list(feed.map(({ title, category, text }) => ({
        icon: category === "社区" ? IconBook : IconTools, title, category, paragraphs: text.split(/\n+/),
      })))}
      <h2 className="lm-section-title">模型小课堂</h2>
      {list(guides)}
      {lesson && !paused && (
        <Sheet open title={lesson.title} className="lm-age-sheet"
          onClose={() => choose(undefined)} returnFocus={() => trigger.current?.focus({ preventScroll: true })}>
          <article className="lm-col lm-col--loose">
            {feed ? lesson.paragraphs.map((text, i) => <p key={i}>{text}</p>) : <p role="status">加载中…</p>}
          </article>
        </Sheet>
      )}
    </>
  );
}
function Controls({
  id,
  view,
  update,
  admin = false,
  step,
}: {
  id: string;
  view: View;
  update: (v: View) => void;
  admin?: boolean;
  step?: Step;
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
        <section className={step ? "lm-col lm-col--loose" : "lm-col lm-panel"} style={step ? undefined : stack}>
          {admin && <h2 className="lm-section-title">监护关系核验</h2>}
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
              <p>核实双方身份和监护关系后再通过。请勿索取证件。</p>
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
                  {view.state === "active" ? "解除关联并暂停今日阅读" : "撤回申请"}
                </Button>
              )}
            </>
          )}
          {adult && step === "guardian" && (
            <>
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
              <Policies embedded />
              <label>
                <input type="checkbox" checked={agree} onChange={(e) => check(e.target.checked)} />{" "}
                我是该用户的成年监护人，同意为管理阅读时间使用年龄段、双方账号关联和用时记录。可随时解除，解除后当天暂停阅读。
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
                    {r.state === "active" ? "解除关联并暂停今日阅读" : "撤回申请"}
                  </Button>
                </>
              )}
            </article>
          ))}
          {step === "band" && (
            <>
              <p>确认未成年后，改为成年需申请核验。已有公开内容需另行申请处理。</p>
              <ChoiceMenu
                label="本人年龄段"
                value={band}
                onChange={pick}
                options={[
                  { value: "", label: "请选择年龄段" },
                  { value: "child", label: "未满 14 周岁" },
                  { value: "14-15", label: "14–15 周岁" },
                  { value: "16-17", label: "16–17 周岁" },
                ]}
              />
              <Button disabled={busy || !band} onClick={() => run("declare", { band })}>
                确认本人年龄段
              </Button>
            </>
          )}
          <span role="status">{msg}</span>
        </section>
    </>
  );
}
export function GuardianReview() {
  const id = sessionUserId();
  return id ? (
    <Controls key={id} id={id} admin view={{ band: "", version: "", required: false }} update={() => {}} />
  ) : null;
}
