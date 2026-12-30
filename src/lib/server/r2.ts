import { AwsV4Signer } from "aws4fetch";
import { modGlbConfig, pairedSite } from "../config";

export function modStorage() {
  const [endpoint, bucket, accessKeyId, secretAccessKey] = [
    process.env.R2_ENDPOINT, process.env.R2_MODS_BUCKET, process.env.R2_MODS_AK, process.env.R2_MODS_SK,
  ].map(value => value?.trim() ?? "");
  if (!endpoint && !bucket && !accessKeyId && !secretAccessKey) return pairedSite ? null : "oss";
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint) ||
      bucket !== "lemo-intl-mods" || !/^[a-f0-9]{32}$/.test(accessKeyId) ||
      !/^[a-f0-9]{64}$/.test(secretAccessKey)) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

type Store = Exclude<ReturnType<typeof modStorage>, null | "oss">;

export async function signModel(store: Store, key: string, upload?: { bytes: number; contentType: string } | "verify") {
  if (!/^mod-parts\/[a-zA-Z0-9]+\/[\w-]+(?:\.processed\.[\w-]+\.glb|\.(?:glb|stl))$/i.test(key)) throw Error("无效模型键");
  const put = upload === "verify" ? undefined : upload;
  const ttl = upload ? modGlbConfig.putExpiresSec : 300;
  const expiresAt = Math.floor(Date.now() / 1000) + ttl;
  const url = new URL(store.endpoint + "/" + store.bucket + "/" + key);
  url.searchParams.set("X-Amz-Expires", String(ttl));
  // 浏览器根据 Blob 实际长度发送 Content-Length，三个约束都须纳入签名。
  const signer = new AwsV4Signer({
    url: url.href, service: "s3", region: "auto", signQuery: true, allHeaders: true,
    accessKeyId: store.accessKeyId, secretAccessKey: store.secretAccessKey,
    method: put ? "PUT" : "GET",
    headers: put ? { "Content-Length": String(put.bytes), "Content-Type": put.contentType,
      "If-None-Match": "*" } : {},
  });
  return { url: (await signer.sign()).url.href, expiresAt, via: "presigned" as const };
}
