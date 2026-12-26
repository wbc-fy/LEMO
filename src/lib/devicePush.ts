import { cabinetBridge } from "./nativeCabinet";
import { androidBridge } from "./nativePush";

const subscriptionOwner = "lemo.push.owner.v1";

export function supportsPush() {
  return window.isSecureContext && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
}

export async function deviceSubscription() {
  if (!supportsPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration?.pushManager.getSubscription() ?? null;
}

export function bindDevice(owner: string) {
  localStorage.setItem(subscriptionOwner, owner);
}

// 切换账号和退出时直接撤销本机订阅。服务端随后收到失效响应或按到期时间清理。
export async function releaseDevice(nextOwner?: string) {
  try {
    void cabinetBridge()?.("signout", { keep: nextOwner || "" }).catch(() => {});
    const native = androidBridge();
    if (native) await native("disable", { keep: nextOwner || "-" });
    const bound = localStorage.getItem(subscriptionOwner);
    if (!bound || nextOwner === bound) return;
    const current = await deviceSubscription();
    if (localStorage.getItem(subscriptionOwner) !== bound) return;
    if (current) await current.unsubscribe();
    localStorage.removeItem(subscriptionOwner);
    if (supportsPush()) {
      const reg = await navigator.serviceWorker.getRegistration("/");
      for (const notice of await reg?.getNotifications({ tag: "lemo-inbox" }) ?? []) notice.close();
    }
  } catch { /* 无权限或已移除的订阅不影响退出 */ }
}
