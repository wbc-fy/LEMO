"use client";

/**
 * 用户管理面板（批次7）：搜索用户 → 特权标记开关（邮箱验证/官方认证/管理员指认）
 * + 封禁管理（选时长，到期自动解封）。
 *
 * 权限依据（全部探针实证）：
 *   - verified/official 直改：users manageRule=ADMIN（P8）+ guard 放行 admin（不回滚）；
 *   - isAdmin 指认/撤销：guard「admin 全放行」分支（P9 管理员可造同级）；
 *     **撤销即时生效**（e.auth 每请求实时读 DB，P18）——UI 确认文案明示；
 *   - 封禁：setUserBan 写 isBanned/bannedUntil，authRule 到期自动放行（BAN-1/2/3）；
 *   - guard 兜底：普通用户即使拿到本面板代码也无法自提（P10/P11 服务端回滚）。
 *
 * 交互取舍：verified/official = 低风险可逆 → 直接乐观更新（失败回滚+toast）；
 * isAdmin = 高危授权 → 先 window.confirm 再走同一乐观更新链（自我撤销有专属警示文案）。
 * 隐私：email 受 emailVisibility 保护本面板拿不到——明示「邮箱仅超管在 /_/ 可见」。
 */
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import Cover from "@/components/ui/Cover";
import SearchInput from "@/components/ui/SearchInput";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { searchUsers, setUserBan, setUserFlag, type UserFlag } from "@/lib/api";
import { banDurationLabel, banDurations } from "@/lib/config";
import { sessionUserId } from "@/lib/pocketbase";
import type { BanDuration, User } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { errText } from "./shared";

/** 三个特权开关的中文文案（toast/confirm 复用） */
const FLAG_LABELS: Record<UserFlag, string> = {
  verified: "邮箱验证",
  official: "官方认证",
  isAdmin: "管理员",
};

/** 封禁到期展示：无值/2099 哨兵 → 永久；PB 空格形日期先转 ISO 再格式化 */
function banUntilText(u: User): string {
  const raw = u.bannedUntil ?? "";
  if (!raw || raw.startsWith("2099")) return "永久";
  return formatDate(raw.replace(" ", "T"));
}

/** 特权开关（role=switch，小药丸 + 文字标签——状态不只靠颜色） */
function FlagSwitch({
  flag,
  checked,
  disabled,
  onToggle,
}: {
  flag: UserFlag;
  checked: boolean;
  disabled?: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${FLAG_LABELS[flag]}开关`}
      className="lm-admin-switch"
      disabled={disabled}
      onClick={() => onToggle(!checked)}
    >
      <span className="lm-admin-switch__dot" aria-hidden />
      <span>{FLAG_LABELS[flag]}</span>
    </button>
  );
}

export default function UsersPanel() {
  const toast = useToast();
  const me = sessionUserId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<User[] | null>(null); // null = 尚未搜索
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [seq, setSeq] = useState(0); // ErrorBox 重试触发
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<User | null>(null);
  const [banDuration, setBanDuration] = useState<BanDuration>("week");
  const [banning, setBanning] = useState(false);

  /* 搜索：300ms 防抖；清空输入回到「未搜索」提示态 */
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      setError("");
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      searchUsers(q)
        .then((list) => { if (active) { setResults(list); setError(""); } })
        .catch((err) => { if (active) { setError(errText(err)); setResults(null); } })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, seq]);

  /** 特权开关（乐观更新，失败回滚 + toast 真错误 + 重试） */
  const toggleFlag = async (u: User, flag: UserFlag, next: boolean) => {
    const before = results;
    setBusyId(u.id);
    setResults((list) => list?.map((x) => (x.id === u.id ? { ...x, [flag]: next } : x)) ?? list);
    try {
      await setUserFlag(u.id, flag, next);
      toast.show(`已${next ? "开启" : "关闭"} @${u.handle} 的「${FLAG_LABELS[flag]}」`, "success");
    } catch (err) {
      setResults(before); // 回滚
      toast.show(`操作失败（已回滚）：${errText(err)}`, "error", () => void toggleFlag(u, flag, next));
    } finally {
      setBusyId(null);
    }
  };

  /** isAdmin 指认/撤销：高危授权，先确认再走 toggleFlag（自我撤销专属警示） */
  const toggleAdmin = async (u: User, next: boolean) => {
    const text = next
      ? `确认将 @${u.handle} 指认为运营管理员？对方将获得后台全部权限：删除任意内容、封禁用户、管理敏感词，以及指认/撤销其他管理员。`
      : u.id === me
        ? `这是你自己的账号：撤销后你将立即失去运营后台权限（页面即时降级），需超管或其他管理员恢复。确认撤销？`
        : `确认撤销 @${u.handle} 的运营管理员权限？撤销即时生效——对方即使在线也会立刻失去权限。`;
    if (!window.confirm(text)) return;
    await toggleFlag(u, "isAdmin", next);
  };

  /** 确认封禁（Sheet 内按钮）：写 isBanned+bannedUntil，本地行同步近似到期时刻 */
  const confirmBan = async () => {
    if (!banTarget) return;
    const label = banDurationLabel(banDuration);
    if (!window.confirm(`确认封禁 @${banTarget.handle}（时长：${label}）？封禁期间该用户无法登录。`)) return;
    setBanning(true);
    try {
      await setUserBan(banTarget.id, banDuration);
      const days = banDurations.find((b) => b.key === banDuration)?.days ?? null;
      const until =
        days === null ? "2099-12-31 23:59:59" : new Date(Date.now() + days * 86400000).toISOString();
      setResults((list) =>
        list?.map((x) => (x.id === banTarget.id ? { ...x, isBanned: true, bannedUntil: until } : x)) ?? list
      );
      toast.show(`已封禁 @${banTarget.handle}（${label}），到期自动解封`, "success");
      setBanTarget(null);
    } catch (err) {
      toast.show(`封禁失败：${errText(err)}`, "error", () => void confirmBan());
    } finally {
      setBanning(false);
    }
  };

  /** 立即解封（Sheet 内按钮；只清 isBanned，残留 bannedUntil 被布尔短路，见 admin.ts） */
  const unban = async (u: User) => {
    if (!window.confirm(`确认解封 @${u.handle}？解封后该用户立即可登录。`)) return;
    setBanning(true);
    try {
      await setUserBan(u.id, null);
      setResults((list) =>
        list?.map((x) => (x.id === u.id ? { ...x, isBanned: false } : x)) ?? list
      );
      toast.show(`已解封 @${u.handle}`, "success");
      setBanTarget(null);
    } catch (err) {
      toast.show(`解封失败：${errText(err)}`, "error");
    } finally {
      setBanning(false);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        按昵称或 LEMO 号（handle）模糊搜索，最多显示 50 条。邮箱仅超级管理员在 PB 后台（/_/）可见，本面板不展示。
      </p>
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="搜索昵称或 LEMO 号…"
        ariaLabel="搜索用户"
      />

      {searching ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="搜索失败" desc={error} onRetry={() => setSeq((s) => s + 1)} />
      ) : results === null ? (
        <EmptyState text="输入昵称或 LEMO 号开始搜索用户" />
      ) : results.length === 0 ? (
        <EmptyState text={`未找到与「${query.trim()}」匹配的用户`} />
      ) : (
        <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
          {results.map((u) => (
            <li key={u.id} className="lm-card lm-card--pad lm-row" style={{ gap: 12, alignItems: "flex-start" }}>
              <span style={{ width: 44, height: 44, borderRadius: "50%", overflow: "hidden", flex: "none" }} aria-hidden>
                <Cover cover={u.avatar} height={44} emojiSize={22} />
              </span>
              <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 8 }}>
                <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                  <span className="lm-col" style={{ minWidth: 0, gap: 0 }}>
                    <b className="lm-ellipsis-1">{u.name}{u.id === me ? "（我）" : ""}</b>
                    <span className="lm-meta lm-ellipsis-1">@{u.handle}</span>
                  </span>
                  <span className="lm-row" style={{ gap: 6, flex: "none", alignItems: "center" }}>
                    {u.isBanned ? (
                      <span className="lm-badge lm-badge--warning">封禁至 {banUntilText(u)}</span>
                    ) : null}
                    <Button
                      size="sm"
                      variant={u.isBanned ? "secondary" : "danger"}
                      onClick={() => { setBanTarget(u); setBanDuration("week"); }}
                    >
                      {u.isBanned ? "封禁管理" : "封禁"}
                    </Button>
                  </span>
                </div>
                <div className="lm-row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <FlagSwitch
                    flag="verified"
                    checked={Boolean(u.verified)}
                    disabled={busyId === u.id}
                    onToggle={(next) => void toggleFlag(u, "verified", next)}
                  />
                  <FlagSwitch
                    flag="official"
                    checked={Boolean(u.official)}
                    disabled={busyId === u.id}
                    onToggle={(next) => void toggleFlag(u, "official", next)}
                  />
                  <FlagSwitch
                    flag="isAdmin"
                    checked={Boolean(u.isAdmin)}
                    disabled={busyId === u.id}
                    onToggle={(next) => void toggleAdmin(u, next)}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 封禁管理抽屉（同一时刻仅此一个 Sheet，遵守模态不嵌套约束） */}
      <Sheet
        open={banTarget !== null}
        onClose={() => setBanTarget(null)}
        title={banTarget ? `封禁管理 · @${banTarget.handle}` : "封禁管理"}
      >
        {banTarget ? (
          <div className="lm-col" style={{ gap: 14 }}>
            <p className="lm-meta" style={{ margin: 0 }}>
              封禁期间该用户无法登录；限时封禁到期后自动解封（无需人工操作）。当前状态：
              {banTarget.isBanned ? `封禁中（至 ${banUntilText(banTarget)}）` : "正常"}。
            </p>
            <div className="lm-col" style={{ gap: 6 }}>
              <span className="lm-field__label">封禁时长</span>
              <ChipRow
                items={banDurations.map((b) => ({ key: b.key, label: b.label }))}
                activeKey={banDuration}
                onChange={(k) => setBanDuration(k as BanDuration)}
                ariaLabel="封禁时长"
              />
            </div>
            <Button variant="danger" block loading={banning} onClick={() => void confirmBan()}>
              确认封禁（{banDurationLabel(banDuration)}）
            </Button>
            {banTarget.isBanned ? (
              <Button variant="secondary" block disabled={banning} onClick={() => void unban(banTarget)}>
                立即解封
              </Button>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
