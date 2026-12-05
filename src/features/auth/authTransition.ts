import type { User } from "@/lib/types";

/** useAuth 的状态快照（与 hook 的 AuthState 同形，抽出来是为了能纯函数单测）。 */
export interface AuthSnapshot {
  user: User | null;
  isLoggedIn: boolean;
  isRemote: boolean;
  loggedOut: boolean;
  ready: boolean;
}

/**
 * 身份变化的**瞬间中间态**（V3.1.1）：
 * `authStore.onChange` 只是通知"换人了"，真正的 `user` 还要等 `remoteBoot()` +
 * `getCurrentUser()` 两个 await 才拿得到。这段时间若继续持有旧 `user`，页面就会
 * 用旧账号的 `myId` 渲染私密列表/弹层——网络越慢窗口越长。
 *
 * 规则：
 * - 先把 user 清空 → 消费方（私密列表、弹层）按 `myId` 变化立即清场；
 * - 登出（nextUserId=null）直接落"已就绪·未登录"，不闪骨架屏；
 * - 换号则落"加载中"，等新资料回来再展示；
 * - `isRemote` 保持原值（它是后端可达性，不是身份）。
 */
export function clearedForIdentityChange(prev: AuthSnapshot, nextUserId: string | null): AuthSnapshot {
  return {
    user: null,
    isLoggedIn: false,
    isRemote: prev.isRemote,
    loggedOut: nextUserId === null && prev.isRemote,
    ready: nextUserId === null,
  };
}
