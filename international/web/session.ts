// 唯一的生产返回源。构建测试版时只允许编排器给出的本机回环地址。
declare const __LEMO_DOMESTIC_ORIGIN__: string;

export type Session = { subject: string; admin: boolean };
export class SessionEnded extends Error {}

let subject: string | null = null;
let verification = 0;
export function sessionUserId() { return subject; }

export function domesticUrl(path: "/community" | "/community?manage=1" | "/me" | "/cabinet") {
  return __LEMO_DOMESTIC_ORIGIN__ + path;
}

// 国际站只请求同源相对路径。浏览器只发送本站会话 Cookie，脚本不接触凭证。
async function request<T>(path: string, body: unknown, owner?: string): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    mode: "same-origin", credentials: "same-origin", referrerPolicy: "same-origin",
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: {
      ...(owner ? { "X-Lemo-Subject": owner } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) throw new SessionEnded("社区登录已失效，请重新进入");
  const result = await response.json();
  if (!response.ok) throw new Error(result?.message || "国际社区暂时不可用");
  return result as T;
}

export async function loadSession(): Promise<Session> {
  const n = ++verification;
  try {
    const state = await request<Session>("/v1/session", {});
    if (n !== verification || typeof state?.admin !== "boolean" ||
        typeof state.subject !== "string" || !/^[a-zA-Z0-9]{32}$/.test(state.subject))
      throw new SessionEnded("登录状态已变化，请重新进入");
    subject = state.subject;
    return { subject, admin: state.admin };
  } catch (error) {
    if (n === verification) subject = null;
    throw error;
  }
}

export async function communityCall<T>(owner: string, path: string, body?: unknown) {
  const n = verification;
  if (!owner || subject !== owner) throw new SessionEnded("当前账号已切换");
  if (!/^\/v1\/(feed|posts|comments|messages|block|report|remove|moderate)$/.test(path))
    throw new Error("无效的社区请求");
  try {
    const data = await request<T>(path, body, owner);
    if (subject !== owner) throw new SessionEnded("当前账号已切换");
    return data;
  } catch (error) {
    if (error instanceof SessionEnded && subject === owner && n === verification) subject = null;
    throw error;
  }
}
