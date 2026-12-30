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
