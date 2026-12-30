export type Access = {
  notice: null | { origin: string; recipient: string; region: string; contact: string; rights: string; version: string };
  revision: string;
  accepted: boolean;
  active: boolean;
  reason: string;
};
export class SessionEnded extends Error {}


type AccessPort = {
  sessionUserId(): string | null | undefined;
  persistedUserId(): string | null | undefined;
  persistedToken(): string | null | undefined;
  token(): string;
  send<T>(path: string, options: Pick<RequestInit, "method" | "cache" | "redirect" | "signal"> & {
    requestKey: null; body: { action: string; revision?: string }
  }): Promise<T>;
};

export function createAccountAccess({ sessionUserId, persistedUserId, persistedToken, token, send }: AccessPort) {
  function checkOwner(owner: string) {
    if (!owner || sessionUserId() !== owner || persistedUserId() !== owner || token() !== persistedToken())
      throw new SessionEnded("登录状态已变化，请重新进入");
  }

  async function accountAction<T>(owner: string, action: "status" | "issue" | "accept" | "revoke", revision?: string) {
    checkOwner(owner);
    const original = token();
    const result = await send<T>("/api/lemo/international/account", {
      method: "POST", requestKey: null, cache: "no-store", redirect: "error",
      body: { action, revision }, signal: AbortSignal.timeout(12000),
    });
    checkOwner(owner);
    if (token() !== original) throw new SessionEnded("登录状态已变化，请重新进入");
    return result;
  }

  return { checkOwner, accountAction };
}

export function createAccountSettings({ paired, sessionUserId, persistedUserId, isDemoSession,
  token, pbUrl, hide, logout, fetch }: {
  paired(): boolean; sessionUserId(): string | null; persistedUserId(): string | null;
  isDemoSession(): boolean; token(): string; pbUrl(): string;
  hide(id: string): Promise<unknown>; logout(): unknown; fetch: typeof globalThis.fetch;
}) {
  function assertIdentity(id: string) {
    if (!id || sessionUserId() !== id || persistedUserId() !== id || isDemoSession()) {
      throw new Error("请重新登录本人的账号后操作");
    }
  }

  async function hideProfileDetails(id: string) {
    if (paired()) throw Error("请在原站管理账号");
    assertIdentity(id);
    await hide(id);
  }

  async function closeAccount(id: string, password: string) {
    if (paired()) throw Error("请在原站管理账号");
    assertIdentity(id);
    const initial = token();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(pbUrl() + "/api/lemo/account/close", {
        method: "POST",
        headers: { Authorization: initial, "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: id, confirm: "注销账号", password }),
        signal: controller.signal,
        redirect: "error",
      });
      if (response.status === 400) return "密码或账号信息不正确，请核对后再试";
      if (response.status === 401) return "登录已失效，请重新登录";
      if (response.status === 403) return "该账号暂不支持自行注销";
      if (response.status === 404) return "当前服务尚未开放注销，请稍后再试";
      if (!response.ok || (await response.json()).closed !== true) throw new Error();
      if (sessionUserId() === id && persistedUserId() === id && token() === initial) logout();
      return null;
    } catch {
      return "未能确认注销结果，请先检查账号状态，避免重复提交";
    } finally {
      clearTimeout(timer);
    }
  }
  return { hideProfileDetails, closeAccount };
}
