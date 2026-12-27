import { androidBridge } from "@/lib/nativePush";
import { sessionUserId } from "@/lib/pocketbase";
import { changeDeviceChannels, getDeviceChannels, type Channels } from "@/lib/api/push";
import { bindDevice } from "@/lib/devicePush";

export async function changeAndroid(owner: string, next: Channels, previous?: string) {
  const native = androidBridge();
  if (!native || sessionUserId() !== owner) throw new Error();
  if (!next.inbox && !next.activity) {
    await native("disable");
    if (previous && sessionUserId() === owner) await changeDeviceChannels({ endpoint: previous, remove: true });
    return;
  }
  const { endpoint } = await native("subscribe");
  if (!endpoint || sessionUserId() !== owner) throw new Error();
  await changeDeviceChannels({ ...next, endpoint, previous });
  if (sessionUserId() !== owner) throw new Error();
  await native("bind", { owner, endpoint });
  if (sessionUserId() !== owner) {
    await native("disable", { keep: sessionUserId() ?? "-" });
    throw new Error();
  }
  bindDevice(owner);
}

// 换令牌只迁移仍有效的授权，不自动续订已关闭或过期的订阅。
export async function readAndroid(owner: string) {
  const native = androidBridge();
  if (!native) throw new Error();
  const device = await native("status", { owner });
  const endpoint = device.endpoint;
  const channels = endpoint && sessionUserId() === owner ? await getDeviceChannels(endpoint)
    : { inbox: false, activity: false };
  if (device.available && device.allowed && device.changed && (channels.inbox || channels.activity)) {
    await changeAndroid(owner, channels, endpoint);
    return { device: await native("status", { owner }), channels };
  }
  return { device, channels };
}
