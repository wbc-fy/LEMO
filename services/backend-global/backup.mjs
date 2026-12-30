// 复用香港既有 HK01 加密任务。只从 stdin 接收密文，不挂载数据库或私钥。
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { AwsClient } from "aws4fetch";

const limit = 23 * 1024 * 1024;
export async function uploadBackup(env, archive, drill = false) {
  const { R2_BACKUP_ENDPOINT: endpoint, R2_BUCKET: bucket, R2_BACKUP_AK: accessKeyId, R2_BACKUP_SK: secretAccessKey } = env;
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint) || bucket !== "lemo-intl-backup" ||
      !/^[a-f0-9]{32}$/.test(accessKeyId) || !/^[a-f0-9]{64}$/.test(secretAccessKey) ||
      archive.length <= 288 || archive.length > limit || archive.subarray(0, 4).toString() !== "HK01")
    throw Error("备份配置或加密包格式无效");
  const s3 = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 0 });
  const digest = createHash("sha256").update(archive).digest("hex");
  const key = (drill ? "check-7013/" : "international/pb/v1/") + new Date().toISOString().slice(0, 10) + "-" + digest + ".lmb";
  const url = endpoint + "/" + bucket + "/" + key;
  const call = async method => {
    const init = method === "PUT" ? { method, body: archive, headers: {
      "Content-Type": "application/octet-stream", "If-None-Match": "*", "X-Amz-Content-Sha256": digest,
    } } : { method };
    const res = await fetch(await s3.sign(url, init), { redirect: "error", signal: AbortSignal.timeout(90000) });
    if (!res.ok && !(method === "PUT" && !drill && res.status === 412)) throw Error("备份请求失败 " + res.status);
    return res;
  };
  await call("PUT");
  try {
    const response = await call("GET");
    if (Number(response.headers.get("content-length")) !== archive.length) throw Error("备份长度不符");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!archive.equals(bytes)) throw Error("备份回读不符");
    return { key, bytes };
  } finally {
    if (drill) await call("DELETE");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let size = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    if ((size += chunk.length) > limit) throw Error("超过加密快照上限");
    chunks.push(chunk);
  }
  const { key } = await uploadBackup(process.env, Buffer.concat(chunks));
  console.log("已核对密文", key);
}
