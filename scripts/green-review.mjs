// 一次只处理一份新稿。由独立后台定时器执行，不启动浏览器，不在网页进程加载凭据。
import green from "@alicloud/green20220302";
import core from "@alicloud/openapi-core";
import OSS from "ali-oss";
import sharp from "sharp";
import { setTimeout as pause } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const runtime = { autoretry: false, maxAttempts: 1, connectTimeout: 2500, readTimeout: 6000 };
export function verdict(response) {
  const body = response?.body,
    d = body?.data;
  if (response?.statusCode !== 200 || body?.code !== 200 || typeof body.requestId !== "string" || !body.requestId.trim() || !d?.riskLevel)
    throw Error("invalid response");
  if (d.riskLevel !== "none" || d.manualTaskId) return "manual";
  if (
    !Array.isArray(d.result) ||
    !d.result.length ||
    d.result.some((x) => !x || x.label !== "nonLabel" || (x.riskLevel !== undefined && x.riskLevel !== "none"))
  )
    return "manual";
  return "none";
}
export function detector(client, makeOSS = (opts) => new OSS(opts)) {
  return {
    async text(content) {
      const request = new green.TextModerationPlusRequest({
        service: "ugc_moderation_byllm_pro",
        serviceParameters: JSON.stringify({ content }),
      });
      return verdict(await client.textModerationPlusWithOptions(request, runtime));
    },
    async image(bytes, check) {
      if (!bytes.length || bytes.length > 8388608) throw Error("size");
      const decoder = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
      const meta = await decoder.metadata();
      if (
        !["png", "jpeg", "webp"].includes(meta.format) ||
        (meta.pages || 1) !== 1 ||
        meta.width > 4096 ||
        meta.height > 4096
      )
        throw Error("unsupported");
      // 移除 GPS 等元数据，不截帧，不裁切。透明图片可能在不同底色展示不同内容。
      if (meta.hasAlpha && !(await decoder.stats()).isOpaque) throw Error("alpha");
      const clean = await decoder.rotate().png().toBuffer();
      if (clean.length > 8388608) throw Error("size");
      check();
      const { statusCode, body } = await client.describeUploadTokenWithOptions(runtime);
      const t = body?.data;
      if (
        statusCode !== 200 ||
        body?.code !== 200 ||
        !t?.securityToken ||
        !t.fileNamePrefix ||
        !t.accessKeyId ||
        !t.accessKeySecret ||
        !t.bucketName
      )
        throw Error("upload");
      const endpoint = new URL(
        /^https?:/.test(t.ossInternetEndPoint) ? t.ossInternetEndPoint : "https://" + t.ossInternetEndPoint,
      );
      if (
        !/^oss-cn-[a-z0-9-]+[.]aliyuncs[.]com$/.test(endpoint.hostname) ||
        endpoint.port ||
        endpoint.username ||
        endpoint.password
      )
        throw Error("endpoint");
      const oss = makeOSS({
        secure: true,
        endpoint: "https://" + endpoint.hostname,
        bucket: t.bucketName,
        accessKeyId: t.accessKeyId,
        accessKeySecret: t.accessKeySecret,
        stsToken: t.securityToken,
        retryMax: 0,
        timeout: 6000,
      });
      const key = t.fileNamePrefix + randomUUID() + ".png";
      check();
      await oss.put(key, clean, { mime: "image/png" });
      check();
      const req = new green.ImageModerationRequest({
        service: "postImageCheckByVL",
        serviceParameters: JSON.stringify({ ossBucketName: t.bucketName, ossObjectName: key }),
      });
      return verdict(await client.imageModerationWithOptions(req, runtime));
    },
  };
}
// 只输出固定环节与分类。供应商异常可能携带正文、签名 URL 和密钥。
export function failureKind(error) {
  if (["size", "unsupported", "alpha", "expired", "upload", "endpoint", "config"].includes(error?.message))
    return error.message;
  if (error?.name === "TimeoutError" || ["ETIMEDOUT", "ReadTimeout"].includes(error?.code)) return "timeout";
  if (error?.cause?.code === "ECONNREFUSED") return "offline";
  if (error?.statusCode === 429) return "limited";
  return "unknown";
}
export async function once(call, ai, report = () => {}) {
  const job = await call({ action: "claim" });
  if (!job) return "idle";
  const { ticket, nonce, images, text, expires } = job;
  const check = () => {
    if (!Number.isFinite(expires) || Date.now() + 10000 >= expires) throw Error("expired");
  };
  const results = [];
  let error = false;
  let stage = "text";
  try {
    check();
    if (text) results.push(await ai.text(text));
    for (let index = 0; index < images && results.every((x) => x === "none"); index++) {
      check();
      stage = "download";
      const bytes = await call({ action: "image", ticket, nonce, index });
      check();
      stage = "image";
      results.push(await ai.image(bytes, check));
    }
  } catch (cause) {
    error = true;
    report(stage, failureKind(cause));
  }
  return (await call({ action: "finish", ticket, nonce, results, error })).state;
}
export async function run(env) {
  if (env.LEMO_AI_REVIEW !== "relaxed") return "off";
  const token = env.LEMO_GREEN_WORKER_TOKEN;
  if (!token || token.trim().length < 32 || !env.LEMO_GREEN_ID?.trim() || !env.LEMO_GREEN_SECRET?.trim())
    throw Error("config");
  const client = new green.default(
    new core.$OpenApiUtil.Config({
      accessKeyId: env.LEMO_GREEN_ID,
      accessKeySecret: env.LEMO_GREEN_SECRET,
      regionId: "cn-shanghai",
      endpoint: "green-cip.cn-shanghai.aliyuncs.com",
    }),
  );
  const call = async (body) => {
    const resp = await fetch("http://127.0.0.1:8090/api/lemo/internal/green", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-Lemo-Green": token },
      body: JSON.stringify(body),
    });
    if (!resp.ok) throw Error("unavailable");
    return body.action === "image" ? Buffer.from(await resp.arrayBuffer()) : (await resp.json()).result;
  };
  return once(call, detector(client), (stage, reason) => console.error("green failure", stage, reason));
}
// 空闲时最多等两秒，积压时每份让出 200ms。保持单任务串行，异常时退避。
export function reviewDelay(state) {
  if (state === "error") return 60000;
  return state === "idle" ? 2000 : 200;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const continuous = process.argv.includes("--watch");
  do {
    try {
      const state = await run(process.env);
      if (state === "off") break;
      if (state !== "idle") console.log("green", state);
      if (continuous) await pause(reviewDelay(state));
    } catch (cause) {
      const reason = failureKind(cause);
      console.error("green unavailable", reason);
      if (!continuous) {
        process.exitCode = 1;
        break;
      }
      // 本机服务滚动重启时提早恢复领取，不对已领取的稿件重发检测。
      await pause(reason === "offline" ? 10000 : 60000);
    }
  } while (continuous);
}
