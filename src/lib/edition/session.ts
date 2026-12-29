import type { RecordModel } from "pocketbase";
import { apiConfig, domesticOrigin, internationalEdition } from "@/lib/config";
import { pb, sessionUserId } from "@/lib/pocketbase";

export type Session = { subject: string; admin: boolean };
export type ActiveSession = Session & { revision: string };
export class SessionEnded extends Error {}

let subject: string | null = null;
let binding: { subject: string; owner: string; revision: string } | undefined;
let reading: {
  subject: string; revision: string; discussion: boolean; interactions: boolean; notifications: boolean;
  likes: boolean; favorites: boolean; reports: boolean;
} | undefined;

// 仅通知图文消费者。权限撤销时换票版本可以不变，不应重置整个站点和未提交的草稿。
let readVersion = 0;
const listeners = new Set<() => void>();
export function publicationVersion() { return readVersion; }
export function observePublications(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notifyReaders() {
  readVersion++;
  for (const listener of listeners) listener();
}
function setReading(next: typeof reading) {
  if (reading === next) return;
  reading = next;
  notifyReaders();
}
export function connectedSubject(owner: string | null) {
  return binding && binding.owner === owner && binding.subject === subject ? subject : "";
}
let verification = 0;
export function communitySubject() { return subject ?? ""; }

export function domesticUrl(path: "/community" | "/community?manage=1" | "/me" | "/cabinet") {
  return domesticOrigin + path;
}

// 国际站只请求同源相对路径。浏览器只发送本站会话 Cookie，脚本不接触凭证。
async function request<T>(path: string, body: unknown, owner?: string, revision?: string): Promise<T> {
  const multipart = path === "/v1/publications" && body instanceof FormData;
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    mode: "same-origin", credentials: "same-origin", referrerPolicy: "same-origin",
    cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(multipart && body.has("photo") ? 120000 : 15000),
    headers: {
      ...(owner ? { "X-Lemo-Subject": owner } : {}),
      ...(revision ? { "X-Lemo-Revision": revision } : {}),
      ...(body === undefined || multipart ? {} : { "Content-Type": "application/json" }),
    },
    body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) throw new SessionEnded("社区登录已失效，请重新进入");
  const result = await response.json();
  if (!response.ok) throw new Error(result?.message || "国际社区暂时不可用");
  return result as T;
}

export async function loadSession(): Promise<ActiveSession> {
  const n = ++verification;
  try {
    const state = await request<ActiveSession & {
      publicationRead?: boolean; publicationDiscussion?: boolean; publicationInteractions?: boolean;
      publicationNotifications?: boolean; publicationLikes?: boolean; publicationFavorites?: boolean; publicationReports?: boolean;
    }>("/v1/session", {});
    if (n !== verification || typeof state?.admin !== "boolean" ||
        typeof state.revision !== "string" || !/^[0-9a-f]{32}$/.test(state.revision) ||
        typeof state.subject !== "string" || !/^[a-zA-Z0-9]{32}$/.test(state.subject))
      throw new SessionEnded("登录状态已变化，请重新进入");
    if (binding?.subject !== state.subject || binding.revision !== state.revision) binding = undefined;
    subject = state.subject;
    const discussion = state.publicationDiscussion === true;
    const interactions = discussion && state.publicationInteractions === true;
    const notifications = discussion && state.publicationNotifications === true;
    const likes = discussion && state.publicationLikes === true;
    const favorites = discussion && state.publicationFavorites === true;
    const reports = discussion && state.publicationReports === true;
    if (!internationalEdition || state.publicationRead !== true) setReading(undefined);
    else if (reading?.subject !== subject || reading.revision !== state.revision || reading.discussion !== discussion ||
      reading.interactions !== interactions || reading.notifications !== notifications || reading.likes !== likes ||
      reading.favorites !== favorites || reading.reports !== reports)
      setReading({ subject, revision: state.revision, discussion, interactions, notifications, likes, favorites, reports });
    return { subject, admin: state.admin, revision: state.revision };
  } catch (error) {
    if (n === verification) { subject = null; setReading(undefined); }
    throw error;
  }
}

export async function communityCall<T>(owner: string, path: string, body?: unknown) {
  const n = verification;
  if (!owner || subject !== owner) throw new SessionEnded("当前账号已切换");
  if (!/^\/v1\/(feed|posts|publications|comments|messages|block|report|remove|moderate|mail|mail\/read|mail\/hide|blocks|discussion|reply|reactions|engagement|web|signout|reports)$/.test(path))
    throw new Error("无效的社区请求");
  try {
    const data = await request<T>(path, body, owner);
    if (subject !== owner) throw new SessionEnded("当前账号已切换");
    return data;
  } catch (error) {
    if (error instanceof SessionEnded && subject === owner && n === verification) {
      subject = null;
      setReading(undefined);
    }
    throw error;
  }
}

export function internationalCall<T>(path: string, body?: unknown) {
  return communityCall<T>(communitySubject(), path, body).catch(error => {
    if (error instanceof SessionEnded && !subject) window.dispatchEvent(new Event("lemo:community-expired"));
    throw error;
  });
}

// 只有启用图文读取并完成账号换票后才能创建。旧读取器不能随账号或开关变化重新生效。
export function publicationTransport() {
  const grant = reading;
  const account = binding;
  if (!grant || !account || account.revision !== grant.revision || account.subject !== grant.subject) return null;
  const current = () => grant === reading && account === binding && subject === grant.subject &&
    sessionUserId() === account.owner ? grant.subject + ":" + grant.revision : "";
  if (!current()) return null;
  const { subject: reader, revision } = grant;

  const allowed = new Set(["query", "detail", "image"]);
  if (grant.discussion) for (const name of ["discussion", "reply"]) allowed.add(name);
  if (grant.notifications) allowed.add("notifications");
  if (grant.likes) allowed.add("like");
  if (grant.favorites) {
    allowed.add("favorite");
    allowed.add("favorites");
  }
  if (grant.reports) allowed.add("flag");
  if (grant.interactions) for (const name of ["engagement", "reaction", "remove", "report"]) allowed.add(name);
  async function send(
    action: "query" | "detail" | "image" | "discussion" | "reply" | "engagement" | "reaction" | "remove" | "report" |
      "notifications" | "like" | "favorite" | "favorites" | "flag",
    body: object,
  ) {
    if (!current() || !allowed.has(action))
      throw new SessionEnded("此功能目前还不被支持");
    if (new TextEncoder().encode(JSON.stringify(body)).length > 16384) throw Error("查询条件过长");
    try {
      const data = await request<unknown>("/v1/publication-" + action, body, reader, revision);
      if (!current()) throw new SessionEnded();
      return data;
    } catch (error) {
      if (error instanceof SessionEnded && current()) {
        setReading(undefined);
        if (typeof window !== "undefined") window.dispatchEvent(new Event("lemo:community-expired"));
      }
      throw Error("国际图文暂时不可用");
    }
  }
  return { current, send, viewer: reader, discussion: grant.discussion, interactions: grant.interactions,
    notifications: grant.notifications, likes: grant.likes, favorites: grant.favorites, reports: grant.reports };
}

export function clearIdentity() {
  setReading(undefined);
  binding = undefined;
  verification++;
  subject = null;
  pb().authStore.clear();
}

// 国际站只参与一次性换票。账号资料和短期访问权由浏览器直接向国内签发端领取。
export async function connectAccount(session: ActiveSession, current: () => boolean) {
  const community = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
  const local = /^http:\/\/localhost:\d+$/.test(community ?? "") && /^http:\/\/127\.0\.0\.1:\d+$/.test(apiConfig.pbUrl);
  if (!internationalEdition || location.origin !== community ||
      (!local && (community !== "https://lemo67.net" || apiConfig.pbUrl !== "https://api.lemo67.com")))
    throw new SessionEnded("站点配置无效");
  const { webCode } = await communityCall<{ webCode: string }>(session.subject, "/v1/web", {});
  if (!current() || !/^[a-zA-Z0-9]{48}$/.test(webCode)) throw new SessionEnded();
  const response = await fetch(apiConfig.pbUrl + "/api/lemo/international/web", {
    method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ webCode }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new SessionEnded();
  const data = await response.json() as { subject: string; token: string; record: RecordModel };
  if (!current() || subject !== data.subject || subject !== session.subject ||
      !data.token?.startsWith("lweb_") || !data.record?.id) throw new SessionEnded();
  pb().authStore.save(data.token, data.record);
  binding = { subject: data.subject, owner: data.record.id, revision: session.revision };
  if (reading) notifyReaders();
}

export async function resolvePeople(ids: string[], direction: "toCommunity" | "toDomestic") {
  const client = pb();
  const token = client.authStore.token;
  if (!subject || !token?.startsWith("lweb_")) throw new SessionEnded();
  const result: Record<string,string> = Object.create(null);
  const unique = Array.from(new Set(ids));
  for (let start = 0; start < unique.length; start += 60) {
    const batch = await client.send<Record<string,string>>("/api/lemo/international/people", {
      method: "POST", body: { ids: unique.slice(start, start + 60), direction }, requestKey: null,
      signal: AbortSignal.timeout(10000), cache: "no-store", redirect: "error",
    });
    if (token !== client.authStore.token) throw new SessionEnded();
    Object.assign(result, batch);
  }
  return result;
}
