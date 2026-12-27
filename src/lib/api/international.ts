import { pb, persistedUserId, sessionUserId } from "@/lib/pocketbase";

export type Access = {
  notice: null | { origin: string; recipient: string; region: string; contact: string; rights: string; version: string };
  revision: string;
  accepted: boolean;
  active: boolean;
  reason: string;
};
export type CommunitySession = { token: string; subject: string; admin: boolean };
export class SessionEnded extends Error {}

export function checkOwner(owner: string) {
  if (!owner || sessionUserId() !== owner || persistedUserId() !== owner)
    throw new SessionEnded("登录状态已变化，请重新进入");
}

export async function accountAction<T>(owner: string, action: "status" | "issue" | "accept" | "revoke", revision?: string) {
  checkOwner(owner);
  const result = await pb().send<T>("/api/lemo/international/account", {
    method: "POST", requestKey: null, cache: "no-store", redirect: "error",
    body: { action, revision }, signal: AbortSignal.timeout(12000),
  });
  checkOwner(owner);
  return result;
}

// 只有本次签发的一次性授权码和社区短期会话能发往锁定的社区源。
// 不使用 PB 客户端发送境外请求，避免自动携带国内登录凭据。
export function communityOrigin(configured = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN) {
  if (configured) {
    const url = new URL(configured);
    if (url.origin === configured && (url.protocol === "https:" ||
        (url.protocol === "http:" && url.hostname === "127.0.0.1" && window.location.hostname === "127.0.0.1")))
      return configured;
  }
  throw new Error("国际社区地址暂不可用");
}

export async function communityCall<T>(owner: string, path: string, body?: unknown, token?: string): Promise<T> {
  checkOwner(owner);
  if (!/^\/v1\/[a-z]+$/.test(path) ||
      (path === "/v1/exchange" ? !!token : !token || !/^[a-zA-Z0-9]{48}$/.test(token))) throw new Error("无效的社区请求");
  const response = await fetch(communityOrigin() + path, {
    method: body === undefined ? "GET" : "POST",
    mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  checkOwner(owner);
  if (response.status === 401) throw new SessionEnded("社区会话已失效，请重新进入");
  const result = await response.json();
  checkOwner(owner);
  if (!response.ok) throw new Error(result?.message || "国际社区暂不可用");
  return result as T;
}

export async function openCommunity(owner: string, access: Access, agree: boolean, current: () => boolean) {
  if (!access.notice || access.notice.origin !== communityOrigin() || access.reason || (!agree && !access.accepted))
    throw new Error("请重新确认开通条件");
  const { code } = await accountAction<{ code: string }>(owner, agree ? "accept" : "issue", access.revision);
  if (!current()) throw new SessionEnded("已离开国际社区");
  if (!/^[a-zA-Z0-9]{48}$/.test(code)) throw new Error("暂时无法进入国际社区");
  return communityCall<CommunitySession>(owner, "/v1/exchange", { code });
}
