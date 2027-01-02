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
import { sessionAccess } from "@/lib/edition/access";
import { remoteBoot } from "@/lib/api/core";
import { getCurrentUser } from "@/lib/api/users";
import { pb, persistedUserId, sessionUserId } from "@/lib/pocketbase";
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

/**
 * 共享身份快照（2026-12-07 首屏性能批）。
 *
 * 问题：首页同时挂 TopNavActions + MessagesBadge 两个 useAuth，每个都跑
 * remoteBoot → getCurrentUser → /api/lemo/self-flags；实测登录态首屏为此多发
 * 一次 self-flags 请求（同一毫秒级窗口内完全重复）。路由切换时 TopBar 重挂也会叠加。
 * 对策：同一会话键（用户 id + token）在途请求共享、完成后缓存 5s。
 * 5s 是有意的短 TTL：既覆盖「同页多消费方 + 首屏双挂载」的重复窗口，
 * 又不至于让换头像/改资料在站内跳转后长期不生效（refresh() 恒绕过缓存）。
 */
type AuthSnapshot = Pick<AuthState, "user" | "isLoggedIn" | "isRemote">;

const SNAPSHOT_TTL_MS = 5_000;
let snapshotCache: { key: string; at: number; value: AuthSnapshot } | null = null;
let snapshotInflight: { key: string; promise: Promise<AuthSnapshot | null> } | null = null;
/* 请求代次：A→B 切号后，旧请求即使迟到也不得覆盖新身份缓存（同键 refresh 乱序同理）。 */
let snapshotSeq = 0;
let snapshotAppliedSeq = 0;

/** 会话键：未登录/登出统一 "anon"，登录后带 id+token（换号/续期必然换键） */
function authSnapshotKey(): string {
  const store = pb().authStore;
  if (!store.isValid) return "anon";
  return `${store.record?.id ?? ""}|${store.token}`;
}

/**
 * 等本地持久化会话水合（AsyncAuthStore 的 initial 是异步入队的）。
 * 不等就会用 "anon" 建第一条快照键，水合事件随后又用 "u1|token" 建第二条，
 * 同一页两个 useAuth 各撞一次 → self-flags 仍然重复（2026-12-07 实测 2 次）。
 * 只有「确实存过会话、但 authStore 还没装上」时才等，最多 100ms。
 */
async function waitForSessionHydration(): Promise<void> {
  const store = pb().authStore;
  if (store.token || !persistedUserId()) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      off();
      clearTimeout(timer);
      resolve();
    };
    const off = store.onChange(finish);
    const timer = setTimeout(finish, 100);
  });
}

async function readAuthSnapshot(force = false, attempt = 0): Promise<AuthSnapshot> {
  await waitForSessionHydration();
  /* 请求身份必须在发起时固定；后续只认这个 key，绝不在完成时用“当前会话”重算。 */
  const key = authSnapshotKey();
  if (!force && snapshotCache && snapshotCache.key === key && Date.now() - snapshotCache.at < SNAPSHOT_TTL_MS) {
    return snapshotCache.value;
  }
  if (!force && snapshotInflight?.key === key) {
    const shared = await snapshotInflight.promise;
    if (shared) return shared;
    /* 共享请求发现身份已变：重新按当前身份读一次，避免把旧身份交给调用方。 */
    if (attempt < 1) return readAuthSnapshot(force, attempt + 1);
    return { user: null, isLoggedIn: false, isRemote: true };
  }

  const seq = ++snapshotSeq;
  const promise = (async (): Promise<AuthSnapshot | null> => {
    // remoteBoot 在客户端会触发 ensureSession（首访自动演示登录 / 复用持久化会话）
    const isRemote = await remoteBoot();
    // 首次启动可能刚恢复账号，改由新身份的共享请求加载资料，避免旧匿名请求重复查两站。
    if (sessionAccess.verifyBothIdentities && authSnapshotKey() !== key) return null;
    const isLoggedIn = sessionUserId() !== null;
    let user: User | null = null;
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
    /* 身份在请求期间发生变化（A→B / 登出 / token 续期）：
       本次结果作废，不写缓存，调用方重读当前身份。 */
    if (authSnapshotKey() !== key) return null;
    const value: AuthSnapshot = { user, isLoggedIn, isRemote };
    /* 同键并发（两个 refresh）乱序返回时，只让代次更大的写缓存。 */
    if (seq > snapshotAppliedSeq) {
      snapshotAppliedSeq = seq;
      snapshotCache = { key, at: Date.now(), value };
    }
    return value;
  })();
  snapshotInflight = { key, promise };
  try {
    const result = await promise;
    if (!result) {
      if (attempt < 1) return readAuthSnapshot(force, attempt + 1);
      return { user: null, isLoggedIn: false, isRemote: true };
    }
    return result;
  } finally {
    if (snapshotInflight?.promise === promise) snapshotInflight = null;
  }
}

export function useAuth(): AuthState & { refresh: () => Promise<void> } {
  const [state, setState] = useState<AuthState>(INITIAL);
  /* V3.1.1：多次 load() 可并行（首访 demo 自动登录会触发 authStore.onChange 二次跑，
     refresh 也能叠加），没有版本保护时后完成的旧请求会覆盖新状态。
     登出/卸载时 invalidate，避免在途请求把上一个身份的用户写回。 */
  const gate = useRef(createRequestGate());

  const load = useCallback(async (force = false) => {
    const token = gate.current.begin();
    const { user, isLoggedIn, isRemote } = await readAuthSnapshot(force);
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

  /* refresh 显式绕过共享快照（资料页保存后要立即看到新头像/新名字） */
  return { ...state, refresh: () => load(true) };
}
