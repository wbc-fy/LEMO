"use client";

/**
 * 批次13 问题2：封禁即时踢出全局监听器（layout.tsx ToastProvider 内挂载——
 * 全站唯一常驻 client 层，任何页面在线都能被踢）。
 *
 * 链路（用户拍板 Q4 双层方案的 UI 层）：管理员 /admin 封禁 → setUserBan PATCH
 * users 行 → PB realtime update 广播（users listRule="" 公开，持旧 token 的
 * 被封禁者也能收到自己的行——P-B5/B6 探针实证）→ subscribeSelfBan 窄判
 * 「update && 本人行 && isBanned===true && bannedUntil 未过期」→ 本组件回调：
 *   logout()（清会话 + choice='out' 防 ensureSession demo 自动重登）
 *   → toast 告知原因 → push("/login")。
 * useAuth 各实例经同一 authStore.onChange 联动，clear() 一次全站翻 loggedOut
 * （封禁踢出零额外状态管理）。数据面对偶兜底在 moderation 职责四（旧 token
 * API 直写 400「账号已被封禁」）——本组件只管 UI 会话层。
 *
 * 生命周期：挂载即试订阅（已有会话）；authStore.onChange 重订阅（登录接入/
 * 登出退订，pb().authStore.onChange 多回调并存合法——useAuth.ts L68 先例）；
 * kickedRef 幂等（多事件/StrictMode 双挂载只踢一次，重登后复位）。
 * 离线/未登录/订阅失败一律 noop（subscribeSelfBan 内部门控）——封禁仍在下次
 * 登录被 authRule 403 拦，功能不崩只是失去实时性。
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { subscribeSelfBan } from "@/lib/api/users";
import { logout, pb, sessionUserId } from "@/lib/pocketbase";

export default function BanKickListener() {
  const toast = useToast();
  const router = useRouter();
  const kickedRef = useRef(false);

  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;

    const onBan = () => {
      if (kickedRef.current) return; // 幂等：只踢一次
      kickedRef.current = true;
      logout(); // 清会话 + out 标记（全站 useAuth 自动翻 loggedOut）
      toast.show("账号已被封禁，如有疑问请联系管理员", "error");
      router.push("/login");
    };

    const attach = () => {
      unsub?.();
      unsub = null;
      if (!sessionUserId()) return; // 登出态：不订阅
      kickedRef.current = false; // （重）登录：复位幂等旗
      void subscribeSelfBan(onBan).then((fn) => {
        if (active) unsub = fn;
        else fn(); // 竞态：effect 已清理 → 立即退订
      });
    };

    attach(); // 挂载即试（已有会话直接进入监听）
    const offAuth = pb().authStore.onChange(attach); // 登录/登出/换号 → 重订阅
    return () => {
      active = false;
      offAuth?.();
      unsub?.();
    };
    // 常驻单例：依赖留空（toast/router 生命周期与全站等长）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null; // 纯监听器，无渲染输出
}
