// 复用队列既有的 head / get / put / del 协议。只在加工镜像内解析独立依赖。
import { createHash } from "node:crypto";
import { AwsV4Signer } from "../../worker/codecs.mjs";
import { resolveWorkerLimits } from "./limits.mjs";
import { makeOssTransport } from "./transport-oss.mjs";

export function makeModelTransport(oss, env, { timeoutMs = 120000 } = {}) {
  const [endpoint, bucket, accessKeyId, secretAccessKey] = [
    env.R2_ENDPOINT, env.R2_MODS_BUCKET, env.R2_MODS_AK, env.R2_MODS_SK,
  ].map(value => value?.trim() ?? "");
  if (!endpoint && !bucket && !accessKeyId && !secretAccessKey) return makeOssTransport(oss, { timeoutMs });
  // 与网页上传及播放签发约定一致。部分配置或无效设置不能切回国内桶。
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint) ||
      bucket !== "lemo-intl-mods" || !/^[a-f0-9]{32}$/.test(accessKeyId) ||
      !/^[a-f0-9]{64}$/.test(secretAccessKey)) throw Error("worker 的 R2 改件配置不完整或无效");
  const { maxGlbBytes } = resolveWorkerLimits(env);

  async function request(method, key, headers = {}, body) {
    if (!/^mod-parts\/[a-zA-Z0-9]+\/[a-zA-Z0-9_.-]+\.(glb|stl)$/.test(key)) throw Error("无效模型键");
    const signer = new AwsV4Signer({
      service: "s3", region: "auto", allHeaders: true, accessKeyId, secretAccessKey,
      url: endpoint + "/" + bucket + "/" + key, method, headers, body,
    });
    const signed = await signer.sign();
    const response = await fetch(signed.url, {
      method, headers: signed.headers, body, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => { throw Error("R2 " + method + " 请求失败"); });
    if (!response.ok && !(method === "DELETE" && response.status === 404)) {
      await response.body?.cancel();
      // 错误会写回加工任务，避免回显凭据、对象地址或上游响应。
      throw Error("R2 " + method + " 失败 status=" + response.status);
    }
    return response;
  }

  return {
    name: "r2:" + bucket,
    async head(key) {
      const { headers } = await request("HEAD", key);
      const etag = (headers.get("etag") || "").replace(/"/g, "").toLowerCase();
      if (!/^[a-f0-9]{32}(-\d+)?$/.test(etag)) throw Error("R2 对象版本无效");
      return { size: Number(headers.get("content-length")), etag };
    },
    async get(key, head) {
      // 领取后只加工核过大小的版本。回填旧产物没有预检，也须在分配内存前限长。
      const response = await request("GET", key, head ? { "If-Match": '"' + head.etag + '"' } : {});
      const size = Number(response.headers.get("content-length"));
      if (!Number.isSafeInteger(size) || size < 1 || size > maxGlbBytes ||
          (head && size !== head.size) || response.headers.has("content-encoding")) {
        await response.body?.cancel();
        throw Error("R2 模型长度或编码无效");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength !== size) throw Error("R2 模型下载不完整");
      return bytes;
    },
    async put(key, bytes, contentType = "model/gltf-binary") {
      if (!/\.processed\.[a-zA-Z0-9_-]+\.glb$/.test(key)) throw Error("只能写入加工产物");
      await request("PUT", key, {
        "Content-Type": contentType, "If-None-Match": "*",
        "X-Amz-Content-Sha256": createHash("sha256").update(bytes).digest("hex"),
      }, bytes);
      return key;
    },
    async del(key) {
      return (await request("DELETE", key)).status;
    },
  };
}
