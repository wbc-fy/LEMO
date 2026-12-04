import PocketBase from "pocketbase";
import { pb } from "./pocketbase";

/** 隔离连接生命周期，避免页面离开后继续重连。 */
export function createIsolatedRealtime() {
  const main = pb();
  const client = new PocketBase(main.baseUrl, main.authStore);
  const stop = () => {
    const realtime = client.realtime;
    // PocketBase 0.28 的公开退订在重连期间只移除监听器，不取消重连定时器。
    (realtime as unknown as { disconnect(): void }).disconnect();
    void realtime.unsubscribe().catch(() => {});
  };
  return { client, stop };
}
