/**
 * M1-d worker —— OSS 传输（服务端到服务端，走内网 endpoint 免流量）
 *
 * transport 接口只有三个方法（head/get/put），与 worker/transport-local.mjs 同形：
 * 队列与加工逻辑因此能在**没有桶权限的环境里**端到端验通，云端只需换注入对象。
 *
 * ⚠ 与签发路由（src/lib/oss.ts）是**两份实现**，不是共享模块：worker 是独立镜像、
 *   不装 Next 依赖，跨目录 import 会把前端运行时拖进来。两份都用 OSS V1 同一算法，
 *   改签名口径时**两处一起改**（与枚举两处同步同款纪律）。
 *
 * 内网 endpoint 换 host 而签名不变 = V1 的 StringToSign 只含 VERB/Content-Type/
 * Expires/CanonicalizedResource，**不含 host**。这条推导在云端还没实测过
 * （src/lib/oss.ts 同处注释也标了 TODO）；若真桶拒，改法是把 get/put 也按公网 endpoint 签。
 */
import { createHmac } from "node:crypto";

const enc = (key) => key.split("/").map(encodeURIComponent).join("/");

function signV1(sk, verb, key, bucket, contentType, expires) {
  const stringToSign = [verb, "", contentType, String(expires), `/${bucket}/${key}`].join("\n");
  return createHmac("sha1", sk).update(stringToSign, "utf8").digest("base64");
}

export function makeOssTransport(env, { timeoutMs = 120000 } = {}) {
  const { ak, sk, bucket, endpoint } = env;
  if (!ak || !sk || !bucket || !endpoint) throw new Error("worker 缺 OSS 凭据（OSS_MODS_*）");

  const url = (key, verb, contentType = "") => {
    const expires = Math.floor(Date.now() / 1000) + 600;
    const sig = signV1(sk, verb, key, bucket, contentType, expires);
    const q =
      `OSSAccessKeyId=${encodeURIComponent(ak)}&Expires=${expires}` +
      `&Signature=${encodeURIComponent(sig)}`;
    return `https://${bucket}.${endpoint}/${enc(key)}?${q}`;
  };

  return {
    name: `oss:${bucket}@${endpoint}`,
    /** 只问体积不取字节。**必须在 get 之前调用**：签发侧的 32MB 上限校验的是客户端
     *  自报的 size，而预签名 PUT 无法限制对象实际大小（V1 签名串不含 Content-Length，
     *  x-oss-content-length-range 只对 PostObject 表单上传有效）——真实闸门只有这里。 */
    async head(key) {
      const r = await fetch(url(key, "HEAD"), { method: "HEAD", signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`OSS HEAD 失败 status=${r.status} key=${key}`);
      return { size: Number(r.headers.get("content-length") || 0), etag: (r.headers.get("etag") || "").replace(/"/g, "").toLowerCase() };
    },
    /** M1-h 清扫用：404 视作已删（幂等），其余非 ok 上抛 */
    async del(key) {
      const r = await fetch(url(key, "DELETE"), { method: "DELETE", signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok && r.status !== 404) throw new Error(`OSS DELETE 失败 status=${r.status} key=${key}`);
      return r.status;
    },
    async get(key) {
      const r = await fetch(url(key, "GET"), { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`OSS GET 失败 status=${r.status} key=${key}`);
      return new Uint8Array(await r.arrayBuffer());
    },
    /* 不提供 list()：列举走 rclone 只读清单（npm run ops:orphans-patrol）。
       sweepOrphansOnce 用 typeof transport.list === "function" 做能力探测，
       这里塞一个必然抛错的方法会让"无列举能力"分支永远进不去。 */
    async put(key, bytes, contentType = "model/gltf-binary") {
      const r = await fetch(url(key, "PUT", contentType), {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: bytes,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) {
        const body = (await r.text().catch(() => "")).slice(0, 200).replace(/\s+/g, " ");
        throw new Error(`OSS PUT 失败 status=${r.status} key=${key} ${body}`);
      }
      return key;
    },
  };
}
