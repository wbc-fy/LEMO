import { createECDH } from "node:crypto";
import { getVapidHeaders } from "web-push";

export function pushConfig() {
  const secret = process.env.LEMO_PUSH_SECRET || "";
  const publicKey = process.env.LEMO_VAPID_PUBLIC_KEY || "";
  const privateKey = process.env.LEMO_VAPID_PRIVATE_KEY || "";
  const subject = process.env.LEMO_VAPID_SUBJECT || "";
  if (secret.length < 32 || !/^mailto:[^@\s]+@[^@\s]+$/.test(subject)) return null;
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (pair.getPublicKey().toString("base64url") !== publicKey) return null;
    return { publicKey, privateKey, subject, secret };
  } catch { return null; }
}

export const supportedEndpoint = (url: unknown): url is string =>
  typeof url === "string" && url.length <= 2048 &&
  /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/send|updates\.push\.services\.mozilla\.com\/wpush\/v[12]|web\.push\.apple\.com)\/[a-zA-Z0-9_.:=-]+$/.test(url) &&
  new URL(url).href === url;

export async function deliver(endpoint: string, config: NonNullable<ReturnType<typeof pushConfig>>) {
  if (!supportedEndpoint(endpoint)) return "gone";
  try {
    // 空载荷信号。通知文字由本机服务工作线程生成。
    const { Authorization } = getVapidHeaders(new URL(endpoint).origin, config.subject,
      config.publicKey, config.privateKey, "aes128gcm");
    const res = await fetch(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
      headers: { Authorization, TTL: "300", Topic: "lemo-inbox", Urgency: "normal" },
    });
    await res.body?.cancel();
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok ? "sent" : "retry";
  } catch { return "retry"; }
}
