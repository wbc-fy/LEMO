"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { showUnsupported } from "@/features/mascot/unsupported";

/**
 * 个人主页操作按钮（小红书式）—— 批次4 解禁真关注：
 * - 看自己：白底「编辑资料」按钮，跳转 /me/edit（批次10 资料编辑页，此前指回 /me 是死循环）；
 * - 看别人（远程已登录）：「关注 / 已关注」两态真按钮——挂载查 getFollowState，
 *   点击 toggleFollow（乐观更新 + 失败回滚 + toast），成功后 router.refresh()
 *   让 RSC 统计行（粉丝数）重取真值；
 * - 看别人（远程未登录）：跳 /login；
 * - 看别人（mock 离线模式）：toast 提示离线不可关注。
 *
 * isSelf 判定沿用批次2 方案：接收主页主人 profileUserId，客户端经 useAuth 比对
 * （服务端读不到客户端会话，且真实 PB id 与 mock "u1" 两套身份空间不可直接比）。
 * SSR 与首帧均落 useAuth 初始态（isSelf=false → 「关注」），水合后 useEffect 更新。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { getFollowState, toggleFollow } from "@/lib/api";

interface FollowButtonProps {
  /** 主页主人的用户 ID（客户端与会话 ID 比对判定 isSelf；toggleFollow 的目标） */
  profileUserId: string;
  /** 紧凑胶囊（作者行内联用，如改件作品详情页）：与主页那颗大按钮同语义，只换外观 */
  compact?: boolean;
}

export default function FollowButton({ profileUserId, compact = false }: FollowButtonProps) {
  const toast = useToast();
  const router = useRouter();
  const { user, isLoggedIn, isRemote, loggedOut, ready } = useAuth();
  const isSelf = isLoggedIn && user?.id === profileUserId;
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const uid = user?.id ?? "";

  /* 挂载/身份变化时拉关注状态（仅"远程 + 已登录 + 非本人"有意义；
     依赖 uid 而非 user 对象——useAuth 每次重载对象身份抖动，字符串稳定） */
  useEffect(() => {
    if (!isRemote || !isLoggedIn || !uid || isSelf) {
      setFollowing(false);
      return;
    }
    let active = true;
    void getFollowState(profileUserId).then((s) => {
      if (active) setFollowing(s);
    });
    return () => {
      active = false;
    };
  }, [isRemote, isLoggedIn, uid, isSelf, profileUserId]);

  if (isSelf) {
    /* 紧凑形态（主页/展柜头像旁）也走同一套缩窄：否则「编辑资料」把小胶囊位撑成
       150px 宽，昵称行的 LEMO 号被挤成省略号（公开展柜实测） */
    return (
      <Link
        href="/me/edit"
        className={compact ? "lm-btn lm-btn--secondary lm-btn--sm" : "lm-btn lm-btn--secondary"}
        style={compact ? { flex: "none" } : { minWidth: 96, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
      >
        编辑资料
      </Link>
    );
  }

  const onClick = async () => {
    if (!capabilities.follow && !following) return showUnsupported();
    /* 三态门控：离线演示 → 提示；登出 → 引导登录；远程登录 → 真关注 */
    if (!ready || !isRemote) {
      toast.show("离线时无法关注", "info");
      return;
    }
    if (loggedOut || !isLoggedIn) {
      router.push("/login");
      return;
    }
    if (busy) return;
    setBusy(true);
    const prev = following;
    setFollowing(!prev); // 乐观更新：点击立即反馈，失败回滚
    try {
      const next = await toggleFollow(profileUserId);
      setFollowing(next);
      toast.show(next ? "已关注" : "已取消关注", "success");
      router.refresh(); // 让 RSC 数据行（粉丝数等）重取服务端真值
    } catch (err) {
      setFollowing(prev); // 回滚
      toast.show(err instanceof Error ? err.message : "关注操作失败，请稍后重试", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant={following ? "secondary" : "primary"}
      className={compact ? "lm-follow lm-follow--compact" : undefined}
      style={compact ? undefined : { minWidth: 96 }}
      disabled={busy}
      onClick={() => void onClick()}
    >
      {following ? "已关注" : "关注"}
    </Button>
  );
}
