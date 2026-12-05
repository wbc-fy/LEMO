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
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  /* V3.1.2：写操作绑定发起时身份（与 useBlocks 同口径）。换号/登出后，
     旧请求的成功提示、失败回滚、busy 复位一律丢弃，避免作用到新会话的按钮上。 */
  const gate = useRef(createRequestGate());
  const ownerRef = useRef<string | null>(user?.id ?? null);
  ownerRef.current = user?.id ?? null;

  /* 身份变化：作废在途写操作并复位按钮态（blocked 由下面的初始态单查重新拉） */
  const identity = user?.id ?? null;
  useEffect(() => {
    gate.current.invalidate();
    setBusy(false);
  }, [identity]);

  /* 初始态单查（身份就绪后；查询失败 false=按钮显「拉黑」，误放行由发送侧兜底） */
  useEffect(() => {
    if (!user?.id || isSelf) return;
    let alive = true;
    getMyBlockOn(profileUserId).then((b) => {
      if (alive) setBlocked(b);
    });
    return () => {
      alive = false;
    };
  }, [user?.id, profileUserId, isSelf]);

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
    if (busy) return;
    const owner = user?.id ?? null;
    const token = gate.current.begin();
    const stillSameSession = () => gate.current.isCurrent(token) && ownerRef.current === owner;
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
      if (!stillSameSession()) return;
      toast.show(next ? "已加入黑名单" : "已解除拉黑", "success");
    } catch (err) {
      if (!stillSameSession()) return; // 换号后的旧失败：不回滚、不弹错
      setBlocked(!next); // 失败回滚
      toast.show(err instanceof Error ? err.message : "操作失败，请稍后重试", "error");
    } finally {
      if (stillSameSession()) setBusy(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="soft"
      loading={busy}
      onClick={() => void onClick()}
      aria-pressed={blocked}
      style={{ minWidth: 72 }}
    >
      {blocked ? "已拉黑" : "拉黑"}
    </Button>
  );
}
