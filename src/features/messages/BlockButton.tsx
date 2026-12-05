"use client";

/**
 * 拉黑按钮（批次12，FollowButton 同款三态门控）—— /u/[handle] 操作行消费。
 * 状态源：getMyBlockOn 挂载单查**我发起的单向**——「被对方拉黑」在 list 规则层
 * 200-空（反枚举设计），不预查不预展示，由对方发送时 400 文案诚实告知。
 * 拉黑=破坏性影响（双向断私信）→ window.confirm 双保险（规范 §04.2）；
 * 乐观更新失败回滚 + toast 真因（FollowButton 教义平移）。
 * isSelf / flag=false → null（本人主页无拉黑语义；入口整体随开关消失，Q4 验收）。
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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

export default function BlockButton({ profileUserId, displayName }: BlockButtonProps) {
  const router = useRouter();
  const toast = useToast();
  const { user, isLoggedIn, isRemote, ready } = useAuth();
  const isSelf = Boolean(user?.id) && user?.id === profileUserId;
  /* null = 未知（身份/目标刚切换或查询中）：此时禁止操作，避免拿旧账号/旧目标的
     关系态去执行写操作（A 已拉黑、B 未拉黑时最危险）。 */
  const [blocked, setBlocked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  /* V3.1.2：状态查询与写操作各一把闸；写操作优先，旧查询不得回填覆盖新结果。 */
  const statusGate = useRef(createRequestGate());
  const actionGate = useRef(createRequestGate());
  const owner = user?.id ?? null;
  const ownerRef = useRef<string | null>(owner);
  ownerRef.current = owner;
  const targetRef = useRef(profileUserId);
  targetRef.current = profileUserId;

  /* 身份或目标变化：作废两个在途请求，回到未知态（查询回来后才有按钮态） */
  useEffect(() => {
    statusGate.current.invalidate();
    actionGate.current.invalidate();
    setBusy(false);
    setBlocked(null);
    if (!owner || isSelf) return;
    const token = statusGate.current.begin();
    let alive = true;
    getMyBlockOn(profileUserId)
      .then((value) => {
        if (!alive || !statusGate.current.isCurrent(token)) return;
        if (ownerRef.current !== owner || targetRef.current !== profileUserId) return;
        setBlocked(value);
      })
      .catch(() => {
        if (!alive || !statusGate.current.isCurrent(token)) return;
        if (ownerRef.current !== owner || targetRef.current !== profileUserId) return;
        setBlocked(false);
      });
    return () => {
      alive = false;
    };
  }, [owner, profileUserId, isSelf]);

  if (!featureFlags.privateMessages || isSelf) return null;

  const onClick = async () => {
    /* 三态门控（FollowButton 同款）：非远程 → info；未登录 → /login；busy 防重 */
    if (!ready || !isRemote) {
      toast.show("后端不可达，离线演示模式暂不能操作黑名单", "info");
      return;
    }
    if (!isLoggedIn) {
      router.push("/login");
      return;
    }
    if (busy || blocked === null) return; // 未知态不操作
    const token = actionGate.current.begin();
    statusGate.current.invalidate(); // 写操作优先：在途的关系态查询不得回填
    const stillSame = () =>
      actionGate.current.isCurrent(token) &&
      ownerRef.current === owner &&
      targetRef.current === profileUserId;
    const next = !blocked;
    if (
      next &&
      !window.confirm(
        `将「${displayName ?? "该用户"}」加入黑名单？双方都无法再互发私信，可随时在「我的 → 黑名单」解除。`
      )
    ) {
      return;
    }
    setBusy(true);
    setBlocked(next); // 乐观更新
    try {
      if (next) await blockUser(profileUserId, owner ?? undefined);
      else await unblockUser(profileUserId, owner ?? undefined);
      if (!stillSame()) return;
      toast.show(next ? "已加入黑名单" : "已解除拉黑", "success");
    } catch (err) {
      if (!stillSame()) return; // 换号/换目标后的旧失败：不回滚、不弹错
      setBlocked(!next); // 失败回滚
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      if (stillSame()) setBusy(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="soft"
      loading={busy || blocked === null}
      onClick={() => void onClick()}
      aria-pressed={blocked === true}
      aria-label={blocked === null ? "正在确认拉黑状态" : undefined}
      style={{ minWidth: 72 }}
    >
      {blocked === null ? "…" : blocked ? "已拉黑" : "拉黑"}
    </Button>
  );
}
