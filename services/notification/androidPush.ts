import { createHash, createPrivateKey, sign } from "node:crypto";

const tokenUrl = "https://oauth2.googleapis.com/token";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
export const nativeEndpoint = (endpoint: unknown): endpoint is string =>
  typeof endpoint === "string" && /^fcm:[A-Za-z0-9_:-]{40,1800}$/.test(endpoint);

// 仅服务端读取凭据。地址固定，不采用配置文件内的 token_uri。
export function androidConfig() {
  try {
    const raw = process.env.LEMO_FCM_ACCOUNT_BASE64;
    if (!raw || (process.env.LEMO_PUSH_SECRET || "").length < 32) return null;
    const { project_id, client_email, private_key } = JSON.parse(Buffer.from(raw, "base64").toString());
    if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project_id) ||
        typeof client_email !== "string" || !client_email.endsWith(".iam.gserviceaccount.com")) return null;
    const key = createPrivateKey(private_key);
    if (key.asymmetricKeyType !== "rsa") return null;
    return { project: String(project_id), email: client_email, key, id: createHash("sha256").update(raw).digest("hex") };
  } catch { return null; }
}

type Config = NonNullable<ReturnType<typeof androidConfig>>;
let cache: { id: string; until: number; token: Promise<string> } | undefined;

async function exchange(config: Config) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = encode({ iss: config.email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUrl, iat, exp: iat + 3600 });
  const jwt = encode({ alg: "RS256", typ: "JWT" }) + "." + claims;
  const assertion = jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), config.key).toString("base64url");
  const response = await fetch(tokenUrl, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(3200),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new Error("授权暂不可用");
  const data = await response.json();
  if (typeof data.access_token !== "string" || !data.access_token || !(data.expires_in > 60))
    throw new Error("授权响应异常");
  if (cache?.id === config.id) cache.until = Date.now() + (Math.min(data.expires_in, 3600) - 60) * 1000;
  return data.access_token as string;
}

export async function sendAndroid(endpoint: string, config: Config | null) {
  if (!config || !nativeEndpoint(endpoint)) return "retry";
  try {
    if (!cache || cache.id !== config.id || cache.until <= Date.now()) {
      const token = exchange(config);
      cache = { id: config.id, until: Date.now() + 5000, token };
      void token.catch(() => { if (cache?.token === token) cache = undefined; });
    }
    const entry = cache;
    const token = await entry.token;
    const res = await fetch("https://fcm.googleapis.com/v1/projects/" + config.project + "/messages:send", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ message: {
        token: endpoint.slice(4), data: { event: "inbox" },
        android: { priority: "HIGH", ttl: "300s", collapse_key: "lemo-inbox" },
      } }),
    });
    if (res.status === 401 && cache === entry) cache = undefined;
    if (res.ok) { await res.body?.cancel(); return "sent"; }
    // 仅明确注销的设备可删除，项目或凭据配置错误不可删设备。
    const data = await res.json();
    if (res.status === 404 && data?.error?.details?.some((d: { errorCode?: string }) =>
      d.errorCode === "UNREGISTERED")) return "gone";
  } catch { /* 不记录令牌、请求体和上游响应 */ }
  return "retry";
}
