import { confirmedBody, pb, persistedUserId, sessionUserId } from "../host/session";

const endpoint = "/api/lemo/patrol";

// 值守和合规操作绑定发起账号，两个入口都在发出请求及接收结果时核对。
async function accountable<T>(accountId: string | null, body: Record<string, unknown>) {
  if (!accountId || sessionUserId() !== accountId || persistedUserId() !== accountId) {
    throw new Error("请重新登录");
  }
  const payload = { ...body, accountId };
  let data: Record<string, unknown> = payload;
  if (body.action === "attest" || body.action === "exportDuty") {
    const token = pb().authStore.token;
    data = await confirmedBody(payload, body.action);
    if (token !== pb().authStore.token || accountId !== sessionUserId() || accountId !== persistedUserId()) {
      throw new Error("账号已切换");
    }
  }
  const result = await pb().send<T>(endpoint, {
    method: "POST",
    body: data,
    requestKey: null,
    cache: "no-store",
    redirect: "error",
  });
  if (accountId !== sessionUserId() || accountId !== persistedUserId()) throw new Error("账号已切换");
  return result;
}

export function requestCompliance<T>(accountId: string, body: Record<string, unknown>) {
  return accountable<T>(accountId, body);
}

export function requestDuty<T>(body: Record<string, unknown>) {
  return accountable<T>(sessionUserId(), body);
}

export type Settings = { mode: string; night: boolean; start: number; end: number; media: boolean };
export type Entry = {
  id: number;
  at: number;
  actor: string;
  action: string;
  scope: string;
  note: string;
  detail: string;
};
export type Snapshot = {
  ai?: {
    mode: "off" | "manual" | "relaxed";
    month: string;
    texts: number;
    images: number;
    budget: number;
    cap: number;
    reserve: number;
    reserved: number;
    remaining: number;
    legacy: number;
  } | null;
  mode: string;
  settings: Settings;
  revision: number;
  items: Entry[];
  more: boolean;
};

export function patrolControls(body: Record<string, unknown> = {}) {
  return pb().send<Snapshot>(endpoint, { method: "POST", body, requestKey: null });
}

export type PublicEntry = {
  kind: string;
  id: string;
  updated: string;
  data: Record<string, unknown>;
  files: string[];
  cloud: string;
};
export type PublicPage = { items: PublicEntry[]; cursor: string };

export function publicQueue(cursor: string) {
  return pb().send<PublicPage>(endpoint, { method: "POST", body: { action: "queue", cursor }, requestKey: null });
}

export function decideMedia(decision: {
  kind: string;
  id: string;
  updated?: string;
  action: "return" | "approve";
  note: string;
  attachmentChecked: boolean;
}) {
  return pb().send(endpoint, {
    method: "POST", requestKey: null, body: { ...decision, checked: true },
  });
}
