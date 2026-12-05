"use client";
/**
 * 认证状态 hook（批次2 Phase 2）——客户端组件读取当前登录态的统一入口。
 *
 * 为什么需要：RSC 在服务端渲染，读不到客户端会话（localStorage 持久化的 PB authStore）；
 * 一切"当前用户"相关的渲染（展柜归属、顶栏头像、我的页、公开主页 isSelf）都必须在客户端
 * 组件里经本 hook 读取。订阅 authStore.onChange → 登录/登出/注册后自动刷新，无需手动 reload。
 *
 * 三态语义（消费方据此决定渲染）：
 *  - isLoggedIn=true            已登录（演示账号或真实账号）→ 展示 user 数据
 *  - loggedOut=true（isRemote 且未登录）→ 展示登录引导（/login）
 *  - 其余（mock 模式，服务器不可达）    → user 回落演示 u1，照常展示（离线演示体验）
 *
 * 动作（login/register/logout）不在本 hook 内封装：UI 直接调 @/lib/pocketbase 的
 * login/register/logout，authStore.onChange 会触发本 hook 重新加载状态。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentUser, remoteBoot } from "@/lib/api";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { createRequestGate } from "@/lib/requestGate";
import { clearedForIdentityChange } from "@/features/auth/authTransition";
import type { User } from "@/lib/types";

export interface AuthState {
  /** 当前用户（会话用户映射，或 mock 模式回落演示 u1）；null = 尚未加载完成或无身份 */
  user: User | null;
  /** 是否有真实 PB 会话（演示自动登录或真实账号登录均算） */
  isLoggedIn: boolean;
  /** 是否远程模式（服务器可达）；false = mock 离线模式 */
  isRemote: boolean;
  /** 远程模式但未登录（显式登出）→ 消费方应展示登录引导 */
  loggedOut: boolean;
  /** 首次加载是否完成（用于区分"加载中"与"加载完但无数据"） */
  ready: boolean;
}

const INITIAL: AuthState = {
  user: null,
  isLoggedIn: false,
  isRemote: false,
  loggedOut: false,
  ready: false,
};

export function useAuth(): AuthState & { refresh: () => Promise<void> } {
  const [state, setState] = useState<AuthState>(INITIAL);
  /* V3.1.1：多次 load() 可并行（首访 demo 自动登录会触发 authStore.onChange 二次跑，
     refresh 也能叠加），没有版本保护时后完成的旧请求会覆盖新状态。
     登出/卸载时 invalidate，避免在途请求把上一个身份的用户写回。 */
  const gate = useRef(createRequestGate());

  const load = useCallback(async () => {
    const token = gate.current.begin();
    // remoteBoot 在客户端会触发 ensureSession（首访自动演示登录 / 复用持久化会话）
    const isRemote = await remoteBoot();
    const isLoggedIn = sessionUserId() !== null;
    let user: User | null = null;
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
    if (!gate.current.isCurrent(token)) return;
    setState({ user, isLoggedIn, isRemote, loggedOut: isRemote && !isLoggedIn, ready: true });
  }, []);

  /* V3.1.1：身份变化必须"立即失效"，而不是等两个 await 跑完。
     换人后旧 user 还挂在 state 上时，消费方仍按旧 myId 渲染私密列表/弹层。 */
  const identityRef = useRef<string | null>(sessionUserId());
  const sync = useCallback(() => {
    const nextId = sessionUserId();
    if (nextId !== identityRef.current) {
      identityRef.current = nextId;
      gate.current.invalidate(); // 在途的旧 load 作废
      setState((prev) => clearedForIdentityChange(prev, nextId));
    }
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    const run = () => {
      if (active) sync();
    };
    run();
    // 订阅会话变化（登录/登出/注册/演示自动登录）→ 自动重载状态
    let unsub: (() => void) | undefined;
    try {
      unsub = pb().authStore.onChange(run);
    } catch {
      /* pb 不可用时忽略订阅（load 已跑一次） */
    }
    return () => {
      active = false;
      gate.current.invalidate();
      if (unsub) unsub();
    };
  }, [sync]);

  return { ...state, refresh: load };
}
