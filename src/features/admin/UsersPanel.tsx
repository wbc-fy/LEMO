"use client";

/**
 * 用户管理面板（批次7；批次13 问题1：挂载即拉全量替代「先搜索才有结果」）。
 * 默认列出全部用户（-created 新在前，真分页 20/页 + 「加载更多」续页），
 * 搜索框变成**过滤器**（300ms 防抖重拉第 1 页，handle~/name~ 模糊匹配）——
 * 旧版空查询给「输入昵称开始搜索」空态被用户点名（后台应显示全部资源而非空白，
 * 帖子/评论面板挂载即拉同款语义；listUsersPaged 与 listPostsPaged 统一 Paged<T>）。
 *
 * 权限依据（全部探针实证）：
 *   - verified/official 直改：users manageRule=ADMIN（P8）+ guard 放行 admin（不回滚）；
 *   - isAdmin 指认/撤销：guard「admin 全放行」分支（P9 管理员可造同级）；
 *     **撤销即时生效**（e.auth 每请求实时读 DB，P18）——UI 确认文案明示；
 *   - 封禁：setUserBan 写 isBanned/bannedUntil，authRule 到期自动放行（BAN-1/2/3）；
 *     批次13 问题2：封禁即时生效双保险——在线会话被 BanKickListener realtime 踢出，
 *     旧 token 写操作被 moderation 封禁拦截（400「账号已被封禁」）；
 *   - guard 兜底：普通用户即使拿到本面板代码也无法自提（P10/P11 服务端回滚）。
 *
 * 交互取舍：verified/official = 低风险可逆 → 直接乐观更新（失败回滚+toast）；
 * isAdmin = 高危授权 → 先 站内确认 再走同一乐观更新链（自我撤销有专属警示文案）。
 * 隐私：email 受 emailVisibility 保护本面板拿不到——仅展示验证状态。
 */
import DesignerManager, { usePrimaryAdmin } from "./DesignerManager";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import Cover from "@/components/ui/Cover";
import SearchInput from "@/components/ui/SearchInput";
import Sheet from "@/components/ui/Sheet";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { listUsersPaged, setUserBan, setUserFlag, type Paged, type UserFlag } from "@/lib/api";
import { deleteAgentQuota, listAgentQuotas, setAgentQuota } from "@/lib/api/admin/users";
import { banDurationLabel, banDurations } from "@/lib/config";
import { sessionUserId } from "@/lib/pocketbase";
import type { BanDuration, User } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { errText } from "./shared";

const PER_PAGE = 20;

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
  const [paged, setPaged] = useState<Paged<User> | null>(null); // null = 首载未完成
  const [searching, setSearching] = useState(true);
  const searchVersion = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [seq, setSeq] = useState(0); // ErrorBox 重试触发
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<User | null>(null);
  const [banDuration, setBanDuration] = useState<BanDuration>("week");
  const [banning, setBanning] = useState(false);
  const [quotas, setQuotas] = useState<Record<string, number>>({});
  const primary = usePrimaryAdmin();
  const [honorTarget, setHonorTarget] = useState<User | null>(null);
  const [quotaTarget, setQuotaTarget] = useState<User | null>(null);
  const [quotaDraft, setQuotaDraft] = useState("20");
  const [savingQuota, setSavingQuota] = useState(false);

  /* 批次13 问题1：挂载即拉全量（空查询=全列表）；输入 300ms 防抖重拉第 1 页 */
  useEffect(() => {
    let active = true;
    searchVersion.current++;
    setSearching(true);
    setLoadingMore(false);
    const timer = setTimeout(() => {
      listUsersPaged(1, PER_PAGE, query.trim())
        .then((p) => { if (active) { setPaged(p); setError(""); } })
        .catch((err) => { if (active) { setError(errText(err)); setPaged(null); } })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [query, seq]);

  /* 额度覆盖批量读（仅管理员可见；无覆盖行=默认） */
  useEffect(() => {
    const ids = (paged?.items ?? []).map((u) => u.id);
    if (ids.length === 0) return;
    let active = true;
    listAgentQuotas(ids)
      .then((rows) => { if (active) setQuotas(Object.fromEntries(rows.map((r) => [r.ownerId, r.dailyLimit]))); })
      .catch(() => { /* 额度读失败不挡用户列表 */ });
    return () => { active = false; };
  }, [paged]);

  const quotaText = (u: User): string => {
    if (u.isAdmin) return "无限";
    const ov = quotas[u.id];
    if (ov === undefined) return "默认";
    return ov === 0 ? "无限" : `${ov}/日`;
  };

  // 清空输入或填入小数不能误设为无限。只有显式填写 0 才表示无限。
  const quotaValid = /^\d+$/.test(quotaDraft) && Number.isSafeInteger(Number(quotaDraft));

  const openQuota = (u: User) => {
    setBanTarget(null);
    setQuotaTarget(u);
    setQuotaDraft(quotas[u.id] !== undefined ? String(quotas[u.id]) : "20");
  };

  const saveQuota = async (limit: number | null) => {
    if (!quotaTarget) return;
    setSavingQuota(true);
    try {
      if (limit === null) await deleteAgentQuota(quotaTarget.id);
      else await setAgentQuota(quotaTarget.id, limit);
      setQuotas((q) => {
        const n = { ...q };
        if (limit === null) delete n[quotaTarget.id];
        else n[quotaTarget.id] = limit;
        return n;
      });
      toast.show(limit === null ? `已恢复 @${quotaTarget.handle} 默认额度` : `已设 @${quotaTarget.handle} 额度为 ${limit === 0 ? "无限" : `${limit}/日`}`, "success");
      setQuotaTarget(null);
    } catch (err) {
      toast.show(`额度设置失败：${errText(err)}`, "error");
    } finally {
      setSavingQuota(false);
    }
  };

  /** 续页追加（id 去重防跨页漂移重复；PatrolPanel「加载更多」同款语义） */
  const loadMore = async () => {
    if (!paged || paged.page >= paged.totalPages || loadingMore) return;
    if (searching) return;
    const version = searchVersion.current;
    setLoadingMore(true);
    try {
      const next = await listUsersPaged(paged.page + 1, PER_PAGE, query.trim());
      if (version !== searchVersion.current) return;
      setPaged(previous => {
        if (!previous || previous.page !== paged.page) return previous;
        const seen = new Set(previous.items.map(x => x.id));
        return { ...next, items: [...previous.items, ...next.items.filter(x => !seen.has(x.id))] };
      });
    } catch (err) {
      if (version === searchVersion.current) toast.show(`加载更多失败：${errText(err)}`, "error");
    } finally {
      if (version === searchVersion.current) setLoadingMore(false);
    }
  };

  /** 行内替换（乐观更新共用）：按 id 打补丁 */
  const patchUser = (id: string, patch: Partial<User>) => {
    setPaged((p) => (p ? { ...p, items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) } : p));
  };

  /** 特权开关（乐观更新，失败回滚 + toast 真错误 + 重试） */
  const toggleFlag = async (u: User, flag: UserFlag, next: boolean) => {
    setBusyId(u.id);
    patchUser(u.id, { [flag]: next });
    try {
      await setUserFlag(u.id, flag, next);
      toast.show(`已${next ? "开启" : "关闭"} @${u.handle} 的「${FLAG_LABELS[flag]}」`, "success");
    } catch (err) {
      patchUser(u.id, { [flag]: u[flag] }); // 回滚原值
      toast.show(`操作失败（已回滚）：${errText(err)}`, "error", () => void toggleFlag(u, flag, next));
    } finally {
      setBusyId(null);
    }
  };

  /** isAdmin 指认/撤销：高危授权，先确认再走 toggleFlag（自我撤销专属警示） */
  const toggleAdmin = async (u: User, next: boolean) => {
    const text = next
      ? `授权 @${u.handle} 后，对方可删除任意内容、封禁用户、管理敏感词和其他管理员。`
      : u.id === me
        ? `你将立即失去后台权限，需由其他管理员或超管恢复。确认撤销？`
        : `确认撤销 @${u.handle} 的管理员权限？立即生效。`;
    if (!await confirmAction(next ? "授予管理员权限" : "撤销管理员权限", text)) return;
    await toggleFlag(u, "isAdmin", next);
  };

  /** 确认封禁（Sheet 内按钮）：写 isBanned+bannedUntil，本地行同步近似到期时刻。
   *  批次13 问题2：对方若在线，BanKickListener 收到 realtime 广播即刻踢出（无需重登生效）。 */
  const confirmBan = async () => {
    if (!banTarget) return;
    const label = banDurationLabel(banDuration);
    if (!await confirmAction("封禁用户", `封禁 @${banTarget.handle}（${label}）？对方将立即下线，期间无法登录、发布或发私信。`)) return;
    setBanning(true);
    try {
      await setUserBan(banTarget.id, banDuration);
      const days = banDurations.find((b) => b.key === banDuration)?.days ?? null;
      const until =
        days === null ? "2099-12-31 23:59:59" : new Date(Date.now() + days * 86400000).toISOString();
      patchUser(banTarget.id, { isBanned: true, bannedUntil: until });
      toast.show(`已封禁 @${banTarget.handle}（${label}）`, "success");
      setBanTarget(null);
    } catch (err) {
      toast.show(`封禁失败：${errText(err)}`, "error", () => void confirmBan());
    } finally {
      setBanning(false);
    }
  };

  /** 立即解封（Sheet 内按钮；只清 isBanned，残留 bannedUntil 被布尔短路，见 admin.ts） */
  const unban = async (u: User) => {
    if (!await confirmAction("解封用户", `确认解封 @${u.handle}？解封后该用户立即可登录。`)) return;
    setBanning(true);
    try {
      await setUserBan(u.id, null);
      patchUser(u.id, { isBanned: false });
      toast.show(`已解封 @${u.handle}`, "success");
      setBanTarget(null);
    } catch (err) {
      toast.show(`解封失败：${errText(err)}`, "error");
    } finally {
      setBanning(false);
    }
  };

  const items = paged?.items ?? [];
  const hasMore = paged ? paged.page < paged.totalPages : false;

  return (
    <div className="lm-admin-users">
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="搜索昵称或 LEMO 号"
        ariaLabel="搜索用户"
      />

      <p role="status" className="lm-admin-caption">
        {searching ? "正在查询…" : paged ? "共 " + paged.totalItems + " 位用户 · 最新注册优先" : "未能获取用户数"}
      </p>
      {searching && !paged ? (
        <SkeletonRows count={5} />
      ) : error ? (
        <ErrorBox title="加载用户失败" desc={error} onRetry={() => setSeq((s) => s + 1)} />
      ) : items.length === 0 ? (
        <EmptyState
          text={query.trim() ? `未找到与「${query.trim()}」匹配的用户` : "暂无用户"}
        />
      ) : (
        <>
          <ul className="lm-admin-users__list" aria-busy={searching} inert={searching || undefined}>
            {items.map((u) => (
              <li key={u.id} className="lm-admin-block">
                <div className="lm-admin-users__identity">
                  <span className="lm-admin-users__avatar" aria-hidden>
                    <Cover cover={u.avatar} height={44} artSize={22} />
                  </span>
                  <div>
                    <b>{u.name}{u.id === me ? "（我）" : ""}</b>
                    <p className="lm-admin-caption">@{u.handle}</p>
                  </div>
                  <div className="lm-admin-users__limits">
                    <span>额度 {quotaText(u)}</span>
                    {u.isBanned && <b>封禁至 {banUntilText(u)}</b>}
                  </div>
                </div>
                <details className="lm-admin-users__manage">
                  <summary>
                    <span>{[u.isAdmin && "管理员", u.official && "官方认证", u.verified && "邮箱已验证"].filter(Boolean).join(" · ") || "普通用户"}</span>
                    <strong>管理账号</strong>
                  </summary>
                  <div className="lm-admin-users__controls">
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
                  <div className="lm-admin-users__actions">
                    <Button size="sm" variant="secondary" onClick={() => openQuota(u)}>调整额度</Button>
                    {primary && <Button size="sm" variant="secondary" onClick={() => setHonorTarget(u)}>荣誉与认证</Button>}
                    <Button size="sm" variant={u.isBanned ? "secondary" : "danger"}
                      onClick={() => { setBanTarget(u); setBanDuration("week"); }}>
                      {u.isBanned ? "封禁管理" : "封禁"}
                    </Button>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          {hasMore ? (
            <Button variant="secondary" block disabled={searching} loading={loadingMore} onClick={() => void loadMore()}>
              加载更多 · {items.length}/{paged?.totalItems ?? items.length}
            </Button>
          ) : (
            <p className="lm-admin-caption">已显示全部结果</p>
          )}
        </>
      )}

      {primary && honorTarget && <DesignerManager key={honorTarget.id} user={honorTarget} close={() => setHonorTarget(null)} />}
      {/* 封禁管理抽屉（同一时刻仅此一个 Sheet，遵守模态不嵌套约束） */}
      <Sheet
        open={banTarget !== null}
        onClose={() => setBanTarget(null)}
        title={banTarget ? `封禁管理 · @${banTarget.handle}` : "封禁管理"}
      >
        {banTarget ? (
          <div className="lm-col" style={{ gap: 14 }}>
            <p className="lm-meta" style={{ margin: 0 }}>
              {banTarget.isBanned ? `封禁中（${banUntilText(banTarget)}）` : "账号正常"} · 限时封禁到期自动解除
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

      {/* 额度调整抽屉（与封禁 Sheet 互斥，遵守模态不嵌套） */}
      <Sheet
        open={quotaTarget !== null}
        onClose={() => setQuotaTarget(null)}
        title={quotaTarget ? `提问额度 · @${quotaTarget.handle}` : "提问额度"}
      >
        {quotaTarget ? (
          <div className="lm-col" style={{ gap: 14 }}>
            <p className="lm-meta" style={{ margin: 0 }}>
              小乐提问 · 当前{quotaText(quotaTarget)}{quotaTarget.isAdmin && "（管理员不限次数）"}
            </p>
            <div className="lm-col" style={{ gap: 6 }}>
              <label className="lm-field__label" htmlFor="quota-limit">每日上限（0 表示无限）</label>
              <input
                className="lm-input"
                id="quota-limit"
                type="number"
                inputMode="numeric"
                min={0}
                value={quotaDraft}
                onChange={(e) => setQuotaDraft(e.target.value)}
                aria-label="每日提问上限"
                aria-invalid={!quotaValid}
              />
              <ChipRow
                items={[
                  { key: "10", label: "10/日" },
                  { key: "20", label: "20/日" },
                  { key: "50", label: "50/日" },
                  { key: "100", label: "100/日" },
                  { key: "0", label: "无限" },
                ]}
                activeKey={quotaDraft}
                onChange={(k) => setQuotaDraft(k)}
                ariaLabel="额度预设"
              />
            </div>
            {!quotaValid && <span role="alert" className="lm-field__error">请输入 0 或正整数</span>}
            <Button block disabled={!quotaValid} loading={savingQuota} onClick={() => void saveQuota(Number(quotaDraft))}>
              保存额度
            </Button>
            <Button variant="secondary" block disabled={savingQuota} onClick={() => void saveQuota(null)}>
              恢复默认
            </Button>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
