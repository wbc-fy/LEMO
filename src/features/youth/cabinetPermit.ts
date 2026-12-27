import { apiConfig } from "@/lib/config";
import { pb, persistedToken, persistedUserId, sessionUserId, type YouthView } from "@/lib/pocketbase";
import { storageGet, storageRemove, storageSet } from "@/lib/utils";

// 只用于断网时继续本机编辑。不能返回 YouthView，不能代替联网判权或打开正常路由。
export const cabinetCheckKey = "lemo.cabinet.localCheck.v1";
const lifetime = 24 * 60 * 60 * 1000;
type Check = { session: string; at: number };

export function canEditLocally(view: YouthView) {
  // 与在线端、安卓一致。存量未分龄账号只有服务端明确无需补确认时才可用。
  return !!view && (view.band === "adult" || view.band === "") &&
    view.required === false && (view.onboarding === undefined || view.onboarding === false) &&
    typeof view.version === "string" && view.version.length > 0;
}

function sameSession(id: string, token: string) {
  return !!id && !!token && id === sessionUserId() && id === persistedUserId() &&
    token === pb().authStore.token && token === persistedToken();
}

// 不额外保存账号、年龄信息和登录凭据。缺少安全上下文或存储权限则等联网核验。
async function fingerprint(id: string, token: string) {
  const data = JSON.stringify([apiConfig.backend, apiConfig.pbUrl, id, token]);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

let revision = 0;
export function forgetCabinetCheck() {
  revision++;
  storageRemove(cabinetCheckKey);
}

export async function recordCabinetCheck(id: string, token: string, view: YouthView) {
  if (!sameSession(id, token)) return;
  if (!canEditLocally(view)) return forgetCabinetCheck();
  const request = ++revision;
  const at = Date.now();
  try {
    const session = await fingerprint(id, token);
    if (request === revision && sameSession(id, token)) storageSet(cabinetCheckKey, { session, at });
  } catch { /* 联网使用不依赖本机记录 */ }
}

export async function localEditorDeadline(id: string, token: string) {
  if (navigator.onLine || !sameSession(id, token)) return 0;
  try {
    const session = await fingerprint(id, token);
    const mark = storageGet<Check | null>(cabinetCheckKey, null);
    const now = Date.now();
    if (navigator.onLine || !sameSession(id, token) || mark?.session !== session ||
        !Number.isSafeInteger(mark.at) || mark.at > now || now - mark.at >= lifetime) return 0;
    return mark.at + lifetime;
  } catch { return 0; }
}
