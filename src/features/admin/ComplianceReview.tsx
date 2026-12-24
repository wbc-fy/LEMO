import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { pb, sessionUserId, persistedUserId } from "@/lib/pocketbase";
import Button from "@/components/ui/Button";
import ChoiceMenu from "@/components/ui/ChoiceMenu";

const kinds = {
  users: "存量账号",
  profiles: "公开资料",
  posts: "公开帖子",
  comments: "评论与回复",
  mod_parts: "改件",
  owned_models: "公开作品",
  virtual_collectibles: "虚拟藏品",
  collection_sets: "公开合集",
  owned_albums: "公开相册",
  shops: "店铺",
  owned_model_parts: "作品改件",
  mod_part_kits: "改件关联",
  cabinet_stages: "展台",
  cabinet_journals: "公开展柜日志",
  reports: "已办举报投诉",
  removed_posts: "移除帖子记录",
  hidden_parts: "隐藏改件记录",
  user_sanctions: "账号处置",
};
export const conclusions: Record<string, string> = {
  disable: "停用登录",
  resume: "恢复登录",
  member: "普通账号",
  official: "官方账号",
  sample: "示例账号",
  test: "测试账号",
  unknown: "身份待核",
  checked: "已核对公开内容",
  hold: "暂停展示并移入待审",
  verified: "已核对原记录",
  missing: "材料缺失",
  followup: "需要跟进",
};
const options = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }));
type Entry = { id: number; at: number; actor: string; decision: string; note: string; gaps: string[] };
type Item = {
  id: string;
  owner?: string;
  category?: string;
  protectedRole?: boolean;
  hint?: string;
  paused?: boolean;
  handle?: string;
  age?: string;
  bound?: boolean;
  banned?: boolean;
  posts?: number;
  comments?: number;
  parts?: number;
  gaps?: string[];
  preview: string;
  link: string;
  media: boolean;
  truncated: boolean;
  version: string;
  revision: number;
  latest?: Entry;
  changed: boolean;
  created: string;
};
type Page = {
  items: Item[];
  groups?: { category: string; accounts: number; paused: number; posts: number; contributors: number }[];
  cursor: string;
  count: number;
  stats?: { total: number; unknown: number; bound: number; admins: number };
};
async function request<T>(accountId: string, body: Record<string, unknown>) {
  const check = () => {
    if (!accountId || accountId !== sessionUserId() || accountId !== persistedUserId()) throw new Error();
  };
  check();
  const data = await pb().send<T>("/api/lemo/patrol", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    requestKey: null,
    body: { ...body, accountId },
  });
  check();
  return data;
}
function EntryLine({ entry }: { entry: Entry }) {
  return (
    <p className="lm-meta">
      {new Date(entry.at).toLocaleString()} · {entry.actor} · {conclusions[entry.decision]} · {entry.note}{" "}
      {entry.gaps.join("、")}
    </p>
  );
}
type Props = { onSaved: () => void };
function RecordForm({ kind, item, actor, onSaved }: { kind: string; item: Item; actor: string } & Props) {
  const [decision, choose] = useState(""),
    [note, write] = useState(""),
    [password, enter] = useState(""),
    [confirmed, confirm] = useState(false),
    [pause, hold] = useState(false);
  const [events, setEvents] = useState<Entry[]>(),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    running = useRef(false);
  const [targetHandle, setHandle] = useState("");
  const access = decision === "disable" || decision === "resume";
  const decisions =
    kind === "users"
      ? item.protectedRole
        ? ["official"]
        : item.paused
          ? ["resume"]
          : [
              "member",
              "sample",
              "test",
              "unknown",
              ...(["sample", "test"].includes(item.category || "") ? ["disable"] : []),
            ]
      : item.gaps
        ? ["verified", "missing", "followup"]
        : ["checked", "followup", ...(["posts", "comments", "mod_parts"].includes(kind) ? ["hold"] : [])];
  const ready =
    decision &&
    confirmed &&
    password &&
    note.trim().length >= 4 &&
    (decision !== "hold" || pause) &&
    (!access || (pause && targetHandle === item.handle));
  async function run(save: boolean) {
    if (running.current || (save && !ready)) return;
    running.current = true;
    setBusy(true);
    fail("");
    enter("");
    try {
      if (save) {
        await request(actor, {
          action: "attest",
          kind,
          id: item.id,
          version: item.version,
          revision: item.revision,
          password,
          decision,
          note,
          confirmed,
          pause,
          ...(access ? { targetHandle, confirmAccess: pause } : {}),
        });
        onSaved();
      } else
        setEvents((await request<{ events: Entry[] }>(actor, { action: "trail", kind, id: item.id })).events);
    } catch {
      fail("未能确认结果。请刷新核对记录、密码及说明，避免重复登记。");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="lm-col" style={{ gap: 10 }}>
      <Button variant="soft" disabled={busy} onClick={() => void run(false)}>
        查看最近 50 条补记
      </Button>
      {events?.map((entry) => <EntryLine key={entry.id} entry={entry} />)}
      {events?.length === 0 && <span>暂无补记</span>}
      <ChoiceMenu
        label="核查结论"
        value={decision}
        options={[
          { value: "", label: "请选择" },
          ...decisions.map((value) => ({ value, label: conclusions[value] })),
        ]}
        onChange={(v) => {
          setHandle("");
          choose(v);
          confirm(false);
          hold(false);
        }}
      />
      <input
        className="lm-input"
        aria-label="核查依据"
        placeholder="依据 4–300 字，请勿记录个人信息"
        maxLength={300}
        value={note}
        onChange={(e) => {
          write(e.target.value);
          confirm(false);
        }}
      />
      {kind === "users" && (
        <span className="lm-meta">
          确认示例或测试后，停止新增公开互动，示例作者会显示平台示例标识。停用登录需另行复核，不计违规。恢复登录不解除封禁或分类限制。
        </span>
      )}
      {access && (
        <>
          <input
            className="lm-input"
            aria-label="重新输入目标乐模号"
            placeholder="重新输入目标乐模号"
            autoComplete="off"
            value={targetHandle}
            onChange={(e) => {
              setHandle(e.target.value);
              hold(false);
              confirm(false);
            }}
          />
          <label>
            <input
              type="checkbox"
              checked={pause}
              onChange={(e) => {
                hold(e.target.checked);
                confirm(false);
              }}
            />{" "}
            确认{conclusions[decision]}并注销旧会话
          </label>
        </>
      )}
      {decision === "hold" && (
        <label>
          <input type="checkbox" checked={pause} onChange={(e) => hold(e.target.checked)} />{" "}
          确认暂停公开展示并转人工待审
        </label>
      )}
      <label>
        <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />{" "}
        我已本人逐项核对原始材料
      </label>
      <input
        className="lm-input"
        aria-label="专项核验密码"
        placeholder="本人管理员密码"
        autoComplete="off"
        type="password"
        value={password}
        onChange={(e) => enter(e.target.value)}
      />
      <Button
        variant={decision === "hold" || decision === "disable" ? "danger" : "primary"}
        disabled={busy || !ready}
        onClick={() => void run(true)}
      >
        {access ? "确认" + conclusions[decision] : decision === "hold" ? "确认暂停并登记" : "确认追加登记"}
      </Button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
function Center({ onSaved }: Props) {
  const [actor] = useState(() => sessionUserId() || ""),
    [kind, setKind] = useState("users"),
    [filter, setFilter] = useState("all"),
    [pages, setPages] = useState([""]),
    [refresh, reload] = useState(0);
  const [page, setPage] = useState<Page>(),
    [selected, select] = useState(""),
    [error, fail] = useState(false),
    [saved, show] = useState(false);
  useEffect(() => {
    let live = true;
    request<Page>(actor, { action: "inventory", kind, filter, cursor: pages[pages.length - 1] })
      .then((p) => {
        if (live) setPage(p);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [actor, kind, filter, pages, refresh]);
  function reset(stack = [""]) {
    show(false);
    fail(false);
    select("");
    setPage(undefined);
    setPages(stack);
    reload((n) => n + 1);
  }
  const stats = page?.stats;
  return (
    <section
      aria-label="专项核查"
      className="lm-col"
      style={{ minWidth: 0, gap: 12, overflowWrap: "anywhere" }}
    >
      <p className="lm-meta">
        只展示摘要。请先核对原文、附件或处置材料。登记不补办实名、不变更权限，也不代替每日巡查。账号分类会影响公开互动和示例标识。登录停用及内容暂停均需单独确认。
      </p>
      <ChoiceMenu
        label="核查对象"
        value={kind}
        options={options(kinds)}
        onChange={(v) => {
          reset();
          setKind(v);
          setFilter("all");
        }}
      />
      <ChoiceMenu
        label="核查筛选"
        value={filter}
        options={options({
          all: "全部（含变更）",
          open: "留存期内未登记",
          followup: "最近登记需跟进",
          ...(kind === "posts"
            ? { examplePosts: "示例账号公开帖", unreviewedExamples: "示例帖 · 未登记" }
            : {}),
          ...(["reports", "user_sanctions", "removed_posts"].includes(kind)
            ? { gaps: "原记录存在缺项" }
            : {}),
          ...(kind === "users"
            ? {
                unclassified: "未分类或待确认",
                member: "普通账号",
                official: "官方账号",
                sample: "示例账号",
                test: "测试账号",
                disabled: "已停用登录",
                unbound: "未绑定",
                unknown: "未申报年龄",
                legacy: "有公开帖子",
              }
            : {}),
        })}
        onChange={(v) => {
          reset();
          setFilter(v);
        }}
      />
      {page?.groups && (
        <section className="lm-col" aria-label="按本人确认类别统计" style={{ gap: 6 }}>
          <strong>账号与公开帖子分布</strong>
          <span className="lm-meta">
            全站统计，按当前分类分开计算。待核账号不计入普通用户。作者数指当前有公开帖的账号，不代表活跃人数。
          </span>
          {["member", "official", "sample", "test", "unknown"].map((category) => {
            const g = page.groups?.find((x) => x.category === category);
            return (
              <div key={category} className="lm-flow-row">
                <strong>{conclusions[category]}</strong>
                <span>
                  {g?.accounts || 0} 个 · 作者 {g?.contributors || 0} · 公开帖 {g?.posts || 0} · 停用{" "}
                  {g?.paused || 0}
                </span>
              </div>
            );
          })}
        </section>
      )}
      {stats && (
        <span>
          共 {stats.total} 个账号 · 已绑定 {stats.bound} · 分龄未申报 {stats.unknown} · 管理员 {stats.admins}
        </span>
      )}
      <div className="lm-flow-row">
        <Button variant="soft" onClick={() => reset()}>
          重新加载
        </Button>
        {page && (
          <span>
            符合条件 {page.count} 条 · 第 {pages.length} 页
          </span>
        )}
      </div>
      {saved && <span role="status">已追加登记</span>}
      {error ? <span role="alert">加载失败，请重新登录或刷新</span> : !page && <span>加载中…</span>}
      {page?.items.map((x) => (
        <article key={x.id} className="lm-panel lm-col" style={{ minWidth: 0, padding: 12, gap: 8 }}>
          <strong>
            {x.id} · {x.changed ? "登记后有变更" : x.latest ? "已有补记" : "未登记"}
          </strong>
          <div>
            {x.preview}
            {x.truncated ? "…" : ""} {x.media ? "请核对关联媒体" : ""}
          </div>
          {x.handle && (
            <Link prefetch={false} href={"/u/" + encodeURIComponent(x.handle)}>
              查看公开主页 · {x.handle}
            </Link>
          )}
          {kind === "mod_parts" && (
            <Link prefetch={false} href={"/mod-parts/" + encodeURIComponent(x.id)}>
              查看改件
            </Link>
          )}
          {x.link && (
            <Link href={"/posts/" + encodeURIComponent(x.link)} prefetch={false}>
              查看原帖
            </Link>
          )}
          <span className="lm-meta">
            {x.created}{" "}
            {x.owner && (
              <>
                {" "}
                · {x.owner} · {x.bound ? "已绑定" : "未绑定"} · {x.age} {x.banned ? "封禁标记" : ""}
              </>
            )}
          </span>
          {kind === "users" && (
            <span>
              公开帖 {x.posts} · 评论 {x.comments} · 改件 {x.parts}
            </span>
          )}
          {x.category && (
            <>
              <strong>
                {conclusions[x.category]} · {x.paused ? "已停用登录" : "未专项停用"}
              </strong>
              <span className="lm-meta">核查线索 · {x.hint}。仅供本人判断。</span>
            </>
          )}
          {x.gaps && <span>{x.gaps.join("、") || "所查字段未见缺失，仍需人工核实"}</span>}
          {x.latest && <EntryLine entry={x.latest} />}
          <Button variant="secondary" onClick={() => select(selected === x.id ? "" : x.id)}>
            {selected === x.id ? "收起核查" : "逐条核查"}
          </Button>
          {selected === x.id && (
            <RecordForm
              actor={actor}
              item={x}
              kind={kind}
              onSaved={() => {
                reset(pages);
                show(true);
                onSaved();
              }}
            />
          )}
        </article>
      ))}
      <div className="lm-flow-row">
        <Button variant="soft" disabled={!page || pages.length < 2} onClick={() => reset(pages.slice(0, -1))}>
          上一页
        </Button>
        <Button
          variant="soft"
          disabled={!page?.cursor}
          onClick={() => page && reset([...pages, page.cursor])}
        >
          下一页
        </Button>
      </div>
    </section>
  );
}
export default function ComplianceReview(props: Props) {
  const [open, toggle] = useState(false);
  useEffect(() => {
    const close = () => toggle(false);
    const switched = () => {
      if (sessionUserId() !== persistedUserId()) close();
    };
    document.addEventListener("visibilitychange", close);
    window.addEventListener("storage", switched);
    const off = pb().authStore.onChange(close);
    return () => {
      document.removeEventListener("visibilitychange", close);
      window.removeEventListener("storage", switched);
      off();
    };
  }, []);
  return (
    <>
      <Button variant="secondary" aria-expanded={open} onClick={() => toggle(!open)}>
        存量账号、公开内容与历史处置复核
      </Button>
      {open && <Center {...props} />}
    </>
  );
}
