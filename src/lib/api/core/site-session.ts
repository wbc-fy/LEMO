import type { RecordModel } from "pocketbase";
import type { SiteRoutes } from "./site-routing";

type Reply = { record: RecordModel; subject: string; token: string; webCode?: string };
const codePattern = /^[A-Za-z0-9]{48}$/;
const invalid = () => Error("登录授权无效或已变化，请从原站重新进入");

// 读公开声明仅用于阻止令牌被送错端。身份、有效期及撤权仍由两个服务端独立检查。
function checked(data: Reply, domestic: boolean) {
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

// 两次兑换均只发送该端的一次性码。配对完成前不写入任一 authStore，不自动重试。
export async function redeemSiteAccount(routes: SiteRoutes, code: string, signal: AbortSignal) {
  async function redeem(origin: string, body: { code: string } | { webCode: string }): Promise<Reply> {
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

type Session = ReturnType<typeof checked>;
export type SitePair = { site: Session; tools: Session };

export async function restorePair(routes: SiteRoutes, saved: string, signal: AbortSignal): Promise<SitePair> {
  const pair = JSON.parse(saved) as SitePair;
  const site = checked(pair.site, false);
  const tools = checked(pair.tools, true);
  return verifyPair(routes, { site, tools }, signal);
}

async function verifyPair(routes: SiteRoutes, pair: SitePair, signal: AbortSignal) {
  const { site, tools } = pair;
  if (site.subject !== tools.subject || site.sid !== tools.sid || site.record.id === tools.record.id) throw invalid();
  for (const side of ["site", "tools"] as const) {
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
  }
  return { site, tools };
}

export async function loadPair(routes: SiteRoutes, saved: string | null, signal: AbortSignal) {
  // 交接证明只属于提交表单的标签页。读后立即移除，失败也不能回落到先前保存的账号。
  const key = "lemo.shared.entry.v1";
  const proof = typeof window === "undefined" ? null : sessionStorage.getItem(key);
  if (proof !== null) {
    sessionStorage.removeItem(key);
    if (!/^[a-f0-9]{64}$/.test(proof)) throw invalid();
  }
  const reply = await fetch("/api/lemo/shared-entry", {
    method: "POST", credentials: proof ? "same-origin" : "omit", mode: "same-origin", redirect: "error", cache: "no-store",
    body: proof ?? undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  signal.throwIfAborted();
  if (reply.status === 204) {
    if (proof) throw invalid();
    return saved ? restorePair(routes, saved, signal) : null;
  }
  if (!reply.ok) throw invalid();
  return redeemSiteAccount(routes, (await reply.json())?.code, signal);
}
