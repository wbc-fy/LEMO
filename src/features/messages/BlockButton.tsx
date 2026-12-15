"use client";

/**
 * 拉黑按钮（批次12，FollowButton 同款三态门控）—— /u/[handle] 操作行消费。
 * 状态源：getMyBlockOn 挂载单查**我发起的单向**——「被对方拉黑」在 list 规则层
 * 200-空（反枚举设计），不预查不预展示，由对方发送时 400 文案诚实告知。
 * 拉黑=破坏性影响（双向断私信）→ 站内面板二次确认（规范 §04.2）；
 * 乐观更新失败回滚 + toast 真因（FollowButton 教义平移）。
 * isSelf / flag=false → null（本人主页无拉黑语义；入口整体随开关消失，Q4 验收）。
 *
 * V3.1.2 身份隔离（含复审）：
 * - 关系态存成 { owner, target, value }，**渲染时**校验归属，不只靠 effect 重置；
 * - 四种状态分开：认证初始化 → 禁用；游客 → 可点跳登录；离线 → 可点给 info；
 *   已登录且关系未知 → 禁用（防止拿旧账号/旧目标的关系态执行写操作）。
 * - 状态查询与写操作分闸，写操作优先，旧查询不得回填覆盖新结果。
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ConfirmActionSheet from "@/components/ui/ConfirmActionSheet";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { blockUser, getMyBlockOn, unblockUser } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import { createRequestGate } from "@/lib/requestGate";

interface BlockButtonProps {
  profileUserId: string;
  /** confirm/toast 文案用展示名（缺省「该用户」） */
  displayName?: string;
}

/** 关系态必须带归属：owner + target 任一不符就当未知 */
interface RelationState {
  owner: string;
  target: string;
  value: boolean;
}

export default function BlockButton({ profileUserId, displayName }: BlockButtonProps) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const isSelf = Boolean(user?.id) && user?.id === profileUserId;
  const owner = user?.id ?? null;

  const [relation, setRelation] = useState<RelationState | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  /* 状态查询与写操作各一把闸；写操作优先，旧查询不得回填覆盖新结果 */
  const statusGate = useRef(createRequestGate());
  const actionGate = useRef(createRequestGate());
  const ownerRef = useRef<string | null>(owner);
  ownerRef.current = owner;
  const targetRef = useRef(profileUserId);
  targetRef.current = profileUserId;

  /* 渲染层校验归属：换号/换目标后旧结果自动失效，不依赖 effect 的时序 */
  const blocked: boolean | null =
    relation && owner && relation.owner === owner && relation.target === profileUserId
      ? relation.value
      : null;

  /* 身份或目标变化：作废两个在途请求，清掉关系态（查询回来后才有按钮态） */
  useEffect(() => {
    statusGate.current.invalidate();
    actionGate.current.invalidate();
    setConfirmBlock(false);
    setBusy(false);
    setRelation(null);
    if (!owner || isSelf) return;
    const token = statusGate.current.begin();
    let alive = true;
    getMyBlockOn(profileUserId)
      .then((value) => {
        if (!alive || !statusGate.current.isCurrent(token)) return;
        if (ownerRef.current !== owner || targetRef.current !== profileUserId) return;
        setRelation({ owner, target: profileUserId, value });
      })
      .catch(() => {
        if (!alive || !statusGate.current.isCurrent(token)) return;
        if (ownerRef.current !== owner || targetRef.current !== profileUserId) return;
        setRelation({ owner, target: profileUserId, value: false });
      });
    return () => {
      alive = false;
    };
  }, [owner, profileUserId, isSelf]);

  if (!featureFlags.privateMessages || isSelf) return null;

  /* 四态：认证初始化 / 游客 / 离线 / 已登录（关系态可能未知） */
  const authPending = !ready;
  const offline = ready && !isRemote;
  const guest = ready && isRemote && !isLoggedIn;
  const relationPending = ready && isRemote && isLoggedIn && !isSelf && blocked === null;
  const disabled = authPending || busy || relationPending;

  const onClick = async (confirmed = false) => {
    if (authPending) return; // 初始化中按钮已禁用，双保险
    if (offline) {
      toast.show("后端不可达，离线演示模式暂不能操作黑名单", "info");
      return;
    }
    if (guest) {
      router.push("/login");
      return;
    }
    if (busy || blocked === null) return; // 关系未知不操作
    if (!blocked && !confirmed) {
      setConfirmBlock(true);
      return;
    }
    if (confirmed && blocked) return;
    const token = actionGate.current.begin();
    statusGate.current.invalidate(); // 写操作优先：在途的关系态查询不得回填
    const stillSame = () =>
      actionGate.current.isCurrent(token) &&
      ownerRef.current === owner &&
      targetRef.current === profileUserId;
    const next = !blocked;
    setBusy(true);
    if (owner) setRelation({ owner, target: profileUserId, value: next }); // 乐观更新（带归属）
    try {
      if (next) await blockUser(profileUserId, owner ?? undefined);
      else await unblockUser(profileUserId, owner ?? undefined);
      if (!stillSame()) return;
      toast.show(next ? "已加入黑名单" : "已解除拉黑", "success");
    } catch (err) {
      if (!stillSame()) return; // 换号/换目标后的旧失败：不回滚、不弹错
      if (owner) setRelation({ owner, target: profileUserId, value: !next }); // 失败回滚
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      if (stillSame()) setBusy(false);
    }
  };

  return (
    <>
    <Button
      size="sm"
      variant="soft"
      loading={busy || relationPending}
      disabled={disabled}
      onClick={() => void onClick()}
      aria-pressed={blocked === true}
      aria-label={relationPending ? "正在确认拉黑状态" : undefined}
      style={{ minWidth: 72 }}
    >
      {relationPending ? "…" : blocked ? "已拉黑" : "拉黑"}
    </Button>
    <ConfirmActionSheet open={confirmBlock && blocked === false} title="加入黑名单？"
      message={`拉黑「${displayName ?? "该用户"}」后，双方将无法互发私信。可在「我的 → 黑名单」解除。`}
      action="确认拉黑" onClose={() => setConfirmBlock(false)}
      onConfirm={() => { setConfirmBlock(false); void onClick(true); }} />
    </>
  );
}
