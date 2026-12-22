import { pb, sessionUserId } from "./pocketbase";

// 仅在主动写入时检查，不在登录、页面挂载或后台队列中弹窗。
// 不缓存跨账号状态，绑定后下次操作直接读取新状态。
export async function canPublish(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const client = pb();
  const owner = sessionUserId();
  if (!owner) return true; // 访客本地模式，远端写入仍受 PB 鉴权
  const state = await client.send<{ enabled: boolean; bound: boolean }>("/api/lemo/sms/status", {
    method: "GET", requestKey: null, cache: "no-store",
  }).catch(() => null);
  if (owner !== sessionUserId()) return false;
  if (state?.enabled === false || state?.bound === true) return true;
  const { promptPhoneBinding } = await import("@/components/ui/ActionDialog");
  if (owner === sessionUserId()) void promptPhoneBinding(state?.enabled === true);
  return false;
}

export async function requirePhone() {
  if (!(await canPublish())) throw Object.assign(new Error("请先完成手机号核验后重试"), { status: 403 });
}
