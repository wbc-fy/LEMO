import { apiConfig } from "../config";
import { isDemoSession, logout, pb, persistedUserId, sessionUserId } from "../pocketbase";

function assertIdentity(id: string) {
  if (!id || sessionUserId() !== id || persistedUserId() !== id || isDemoSession()) {
    throw new Error("请重新登录本人的账号后操作");
  }
}

export async function hideProfileDetails(id: string) {
  assertIdentity(id);
  await pb().collection("users").update(id, { gender: "保密", region: "" });
}

export async function closeAccount(id: string, password: string) {
  assertIdentity(id);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(apiConfig.pbUrl + "/api/lemo/account/close", {
      method: "POST",
      headers: { Authorization: pb().authStore.token, "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: id, confirm: "注销账号", password }),
      signal: controller.signal,
      redirect: "error",
    });
    if (response.status === 400) return "密码或账号信息不正确，请核对后再试";
    if (response.status === 401) return "登录已失效，请重新登录";
    if (response.status === 403) return "该账号暂不支持自行注销";
    if (response.status === 404) return "当前服务尚未开放注销，请稍后再试";
    if (!response.ok || (await response.json()).closed !== true) throw new Error();
    if (sessionUserId() === id && persistedUserId() === id) logout();
    return null;
  } catch {
    return "未能确认注销结果，请先检查账号状态，避免重复提交";
  } finally {
    window.clearTimeout(timer);
  }
}
