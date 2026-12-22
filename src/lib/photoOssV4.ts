/** 仅供展柜照片服务端使用。改件签名和 worker 保持独立。 */
import { createHash, createHmac } from "node:crypto";

type Credentials = { bucket: string; endpoint: string; ak: string; sk: string; region: string };
const algorithm = "OSS4-HMAC-SHA256";
const service = "aliyun_v4_request";
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();

// 从照片桶公网地域域名推导签名地域。拒绝无地域的加速域名和内网地址，避免猜错地域。
export function photoRegion(endpoint: string) {
  const region = /^oss-([a-z0-9]+(?:-[a-z0-9]+)+)\.[a-z0-9.-]+$/.exec(endpoint)?.[1];
  return region?.endsWith("-internal") ? undefined : region;
}

function signingContext(c: Credentials) {
  const timestamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = timestamp.slice(0, 8);
  const scope = [day, c.region, "oss", service].join("/");
  const dateKey = hmac("aliyun_v4" + c.sk, day);
  const regionKey = hmac(dateKey, c.region);
  const signingKey = hmac(hmac(regionKey, "oss"), service);
  return {
    host: c.bucket + "." + c.endpoint,
    timestamp,
    scope,
    fields: {
      "x-oss-signature-version": algorithm,
      "x-oss-credential": c.ak + "/" + scope,
      "x-oss-date": timestamp,
    },
    sign: (message: string) => hmac(signingKey, message).toString("hex"),
  };
}

/** PostObject 的签名输入是 Base64 编码后的完整策略。缩略图和展示图锁定精确长度。 */
export function photoUploadForm(c: Credentials, key: string, bytes: number, minimum = bytes) {
  const ctx = signingContext(c);
  const expiresAt = Math.floor(Date.now() / 1000) + 900;
  const fields = { key, "Content-Type": "image/jpeg", "x-oss-forbid-overwrite": "true", ...ctx.fields };
  const policy = Buffer.from(
    JSON.stringify({
      expiration: new Date(expiresAt * 1000).toISOString(),
      conditions: [
        { bucket: c.bucket },
        ...Object.entries(fields).map(([name, value]) => ({ [name]: value })),
        ["content-length-range", minimum, bytes],
      ],
    }),
  ).toString("base64");
  return {
    key,
    expiresAt,
    contentType: fields["Content-Type"],
    uploadUrl: "https://" + ctx.host + "/",
    fields: { ...fields, policy, "x-oss-signature": ctx.sign(policy) },
  };
}

/** 仅服务端请求使用，绑定方法与主机。规范路径包含桶名，实际 URL 用虚拟主机。 */
export function photoObjectUrl(c: Credentials, key: string, method: "GET" | "DELETE") {
  const ctx = signingContext(c);
  const path = "/" + key.split("/").map(encodeURIComponent).join("/");
  const query = new URLSearchParams({
    ...ctx.fields,
    "x-oss-additional-headers": "host",
    "x-oss-expires": "60",
  });
  query.sort();
  const canonical = [
    method,
    "/" + c.bucket + path,
    query.toString(),
    "host:" + ctx.host + "\n",
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const digest = createHash("sha256").update(canonical).digest("hex");
  const signature = ctx.sign([algorithm, ctx.timestamp, ctx.scope, digest].join("\n"));
  query.set("x-oss-signature", signature);
  return "https://" + ctx.host + path + "?" + query;
}
