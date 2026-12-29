import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const maxBytes = 5 * 1024 * 1024;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const validSize = size => Number.isSafeInteger(size) && size > 0 && size <= maxBytes;
const matches = (value, pattern) => typeof value === "string" && pattern.test(value);

// 仅由国际服务显式注入私有桶配置，不读取国内 OSS、默认 AWS 配置或任意端点。
// curl 8.3+ 通过子进程专用变量展开凭据，参数和错误消息均不得包含凭据。
export function configuredStorage(env) {
  if (env.LEMO_PUBLICATION_R2_CONFIG === undefined) return;
  try {
    const path = env.LEMO_PUBLICATION_R2_CONFIG;
    if (!isAbsolute(path)) throw Error();
    const info = statSync(path);
    if (!info.isFile() || info.size > 4096) throw Error();
    const config = JSON.parse(new TextDecoder("utf-8", { fatal:true }).decode(readFileSync(path)));
    if (Object.keys(config).some(k =>
      !["accountId","bucket","accessKeyId","secretAccessKey","timeoutMs"].includes(k))) throw Error();
    return createObjectStorage(config);
  } catch {
    throw Error("私有对象存储配置无效");
  }
}

export function createObjectStorage(config, run = execFile) {
  const { accountId, bucket, accessKeyId, secretAccessKey, timeoutMs = 15000 } = config ?? {};
  if (!matches(accountId, /^[a-f0-9]{32}$/) ||
      !matches(bucket, /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/) ||
      !matches(accessKeyId, /^[A-Za-z0-9]{16,128}$/) ||
      !matches(secretAccessKey, /^[A-Za-z0-9+/=_-]{32,128}$/) ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
    throw new Error("私有对象存储配置无效");
  }
  const origin = "https://" + accountId + ".r2.cloudflarestorage.com/" + bucket;
  const windows = process.platform === "win32";
  const curl = windows ? join(process.env.SystemRoot, "System32", "curl.exe") : "/usr/bin/curl";

  async function request(key, size, sha256, body, remove = false, signal) {
    if (!matches(key, /^private\/[a-z][a-z0-9-]{0,31}\/[a-f0-9]{64}$/) ||
        (!remove && (!validSize(size) || !matches(sha256, /^[a-f0-9]{64}$/)))) {
      throw new Error("私有对象标识或校验信息无效");
    }
    const args = [
      "--disable", "--silent", "--proto", "=https", "--noproxy", "*",
      "--aws-sigv4", "aws:amz:auto:s3", "--variable", "%LEMO_R2_AUTH", "--expand-user", "{{LEMO_R2_AUTH}}",
      "--max-time", String(timeoutMs / 1000), "--write-out", "%{http_code}",
    ];
    if (remove) args.push("--request", "DELETE");
    else if (body) {
      // 单次条件写入，禁止先查再写。超时后状态未知，不自动重试或降级覆盖。
      args.push("--request", "PUT", "--header", "If-None-Match: *",
        "--header", "Content-Type: application/octet-stream", "--header", "x-amz-content-sha256: " + sha256,
        "--data-binary", "@-");
    } else {
      args.push("--max-filesize", String(size));
    }
    args.push("--url", origin + "/" + key);
    const options = {
      windowsHide: true, signal, timeout: timeoutMs, killSignal: "SIGKILL", encoding: "buffer",
      maxBuffer: body || remove ? 4096 : size + 3,
      env: { ...(windows ? { SystemRoot: process.env.SystemRoot } : {}), LEMO_R2_AUTH: accessKeyId + ":" + secretAccessKey },
    };
    const output = await new Promise((resolve, reject) => {
      const child = run(curl, args, options, (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin.on("error", reject);
      child.stdin.end(body);
    }).catch(() => { throw new Error("私有对象传输失败"); });
    // curl 默认不跟随重定向。只接受完整的 200，绝不把错误页或分段响应当成对象。
    const status = output.subarray(-3).toString("latin1");
    if (remove && status === "204") return;
    if (body && status === "412") throw Object.assign(new Error("私有对象已存在"), { code: "EXISTS" });
    if (remove || status !== "200") throw new Error("私有对象请求失败");
    if (body) return { size, sha256 };
    const bytes = output.subarray(0, -3);
    if (bytes.length !== size || digest(bytes) !== sha256) throw new Error("私有对象校验失败");
    return bytes;
  }

  return {
    destination: digest(origin),
    async remove(key) {
      if (!matches(key, /^private\/intl-photo\/[a-f0-9]{64}$/)) throw Error("私有对象标识无效");
      return request(key, undefined, undefined, undefined, true);
    },
    async put(key, bytes, signal) {
      if (!(bytes instanceof Uint8Array) || !validSize(bytes.byteLength)) throw new Error("私有对象内容无效");
      const body = Buffer.from(bytes);
      return request(key, body.length, digest(body), body, false, signal);
    },
    async get(key, expected, signal) {
      return request(key, expected?.size, expected?.sha256, undefined, false, signal);
    },
  };
}
