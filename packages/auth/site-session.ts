type Account = { id: string; collectionName?: string };
export type SiteReply<T extends Account> = { record: T; subject: string; token: string; webCode?: string };
export const codePattern = /^[A-Za-z0-9]{48}$/;
export const invalid = () => Error("登录授权无效或已变化，请从原站重新进入");

// 读公开声明仅用于阻止令牌被送错端。身份、有效期及撤权仍由两个服务端独立检查。
export function checked<T extends Account>(data: SiteReply<T>, domestic: boolean) {
  if (typeof data?.subject !== "string" || !/^[A-Za-z0-9]{32}$/.test(data.subject) ||
      typeof data.record?.id !== "string" || !/^[a-z0-9]{15}$/.test(data.record.id) ||
      (data.record.collectionName !== undefined && data.record.collectionName !== "users") ||
      typeof data.token !== "string" || !/^lweb_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.token)) throw invalid();
  const payload = data.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const claims = JSON.parse(atob(payload));
  const sid = domestic ? claims.sid : claims.toolSid;
  if (!Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000 ||
      typeof sid !== "string" || !/^[a-f0-9]{64}$/.test(sid) ||
      (domestic ? claims.aud !== "lemo-web" : claims.aud !== "lemo-full" || claims.subject !== data.subject)) throw invalid();
  return { expires: claims.exp * 1000, sid, record: data.record, token: data.token, subject: data.subject };
}

export type SitePair<T extends Account> = {
  site: ReturnType<typeof checked<T>>;
  tools: ReturnType<typeof checked<T>>;
};

export function checkPair<T extends Account>({ site, tools }: SitePair<T>) {
  const now = Date.now();
  if (site.expires <= now || tools.expires <= now) throw invalid();
  if (site.subject !== tools.subject || site.sid !== tools.sid || site.record.id === tools.record.id) throw invalid();
}

type SiteRoutes = Readonly<{ site: string; tools: string }>;

/** 每站只接收自己的短码与凭证。原站负责同源交接及保存复核成功的结果。 */
export function createSiteSession<T extends Account>(fetch: typeof globalThis.fetch) {
  // 两次兑换均只发送该端的一次性码。配对完成前不写入任一 authStore，不自动重试。
  async function redeemSiteAccount(routes: SiteRoutes, code: string, signal: AbortSignal) {
    async function redeem(origin: string, body: { code: string } | { webCode: string }): Promise<SiteReply<T>> {
      signal.throwIfAborted();
      const result = await fetch(origin + "/api/lemo/international/web", {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (!result.ok) throw invalid();
      const data = await result.json();
      signal.throwIfAborted();
      return data;
    }
    if (typeof code !== "string" || !codePattern.test(code)) throw invalid();
    const response = await redeem(routes.site, { code });
    const site = checked(response, false);
    const { webCode } = response;
    if (typeof webCode !== "string" || !codePattern.test(webCode) || webCode === code) throw invalid();
    const tools = checked(await redeem(routes.tools, { webCode }), true);
    return verifyPair(routes, { site, tools }, signal);
  }

  async function restorePair(routes: SiteRoutes, saved: string, signal: AbortSignal, active = false): Promise<SitePair<T>> {
    const pair = JSON.parse(saved) as SitePair<T>;
    const site = checked(pair.site, false);
    const tools = checked(pair.tools, true);
    return verifyPair(routes, { site, tools }, signal, active);
  }

  async function verifyPair(routes: SiteRoutes, pair: SitePair<T>, signal: AbortSignal, active = false) {
    const { site, tools } = pair;
    checkPair(pair);
    const checks = (["site", "tools"] as const).map(async side => {
      const { token, record, subject } = pair[side];
      signal.throwIfAborted();
      const result = await fetch(routes[side] + "/api/lemo/international/identity", {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { Authorization: token }, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (!result.ok) throw invalid();
      const reply = await result.json();
      signal.throwIfAborted();
      if (reply?.record?.id !== record.id || (reply.subject !== undefined && reply.subject !== subject)) throw invalid();
    });
    if (active) {
      // 已登录会话在任一端失败时立即退出，不能等慢端超时。
      await Promise.all(checks);
    } else {
      // 首次恢复尚未写入任何 SDK。两次读取均有独立超时，不能因切页断网吞掉另一端的明确拒绝。
      const results = await Promise.allSettled(checks);
      const failures = results.filter(result => result.status === "rejected");
      const denial = failures.find(({ reason }) => !(reason instanceof TypeError ||
        (reason instanceof DOMException && reason.name === "AbortError")));
      if (failures.length) throw (denial ?? failures[0]).reason;
    }
    signal.throwIfAborted();
    // 两次远端核验期间，较早过期的一张票可能已失效。
    checkPair(pair);
    return { site, tools };
  }

  return { redeemSiteAccount, restorePair };
}
