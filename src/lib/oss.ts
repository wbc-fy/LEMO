/**
 * ============================================================
 * 乐模 LEMO —— OSS 预签名原语（M1-c，**服务端专用**）
 * ============================================================
 * 为什么是"浏览器直传 + 预签名 URL"而不是"文件过一遍我们的服务器"：
 *   VPS 出口只有 3 Mbps（实测 0.44 MB/s，见 [[出口带宽与下载并发]]），一个 100MB 的
 *   GLB 上下行都过容器 = 单文件独占出口近 8 分钟 + Node 侧缓冲把 2C2G 的 654MB 余量
 *   吃掉一块。直传让字节只走「浏览器 ↔ OSS」一段，服务器只签发一个 URL。
 *   授权落在 **URL 层**（私有桶 + 签名，见 LESSONS §9.4），不进请求体、不进前端代码。
 *
 * 为什么签名写在这里而不是 PocketBase 钩子里：
 *   PB 的 JSVM 只有 `$security.hs256`（输出十六进制），拿不到原始字节做 HMAC 链式派生，
 *   而 Node 侧 `node:crypto` 是完整实现。**本文件只能被 route handler / RSC import，
 *   绝不出现在 client component 的依赖链里**（AK/SK 会跟着打进浏览器包）。
 *
 * 签名版本 = **V1**（`OSSAccessKeyId/Expires/Signature` 三元组）：
 *   算法是「一次 HMAC-SHA1(SK, StringToSign) 取 base64」，无派生链、无规范请求串，
 *   实现面最小、可肉眼核对。阿里云官方仍支持 V1，推荐位是 V4；若哪天桶/区域拒收 V1，
 *   替换点集中在本文件两个函数内，路由与客户端契约（返回 {key, uploadUrl}）不变。
 *
 * Content-Type 由**服务端定值**（`modGlbConfig.contentType`）并参与签名：
 *   浏览器对 `.glb` 的 File.type 经常是空串（OS 未登记该扩展名），"按客户端给的类型签"
 *   会造出一批签名不匹配的 403。定值之后客户端 PUT 必须带同一个头，桶 CORS 的
 *   AllowedHeaders=* 已覆盖（预检会问 content-type）。
 */
import { createHmac } from "node:crypto";

import { modGlbConfig } from "./config";

export interface OssTicket {
  /** OSS 对象键（不含桶名），形如 mod-parts/<uid>/<nano>.glb */
  key: string;
  /** 预签名 PUT URL，浏览器直接 PUT 文件字节即可 */
  uploadUrl: string;
  /** 该 URL 的失效时刻（Unix 秒） */
  expiresAt: number;
  /** 客户端 PUT 必须携带的 Content-Type（与服务端签名值一致，否则 403 SignatureDoesNotMatch） */
  contentType: string;
}

interface OssCreds {
  ak: string;
  sk: string;
  bucket: string;
  endpoint: string;
}

/** 占位符（`<…>`）与空值同等对待 = 未配置。同 turnstile 路由的降级判据：
 *  拿假密钥去签，用户看到的是"上传失败"，而真相是这台环境没配桶——必须能一眼分开。 */
function isPlaceholder(v: string): boolean {
  return !v || v.startsWith("<");
}

/** 凭据齐备则返回，否则 null（调用方负责降级成诚实的 503，不抛异常） */
export function ossCreds(): OssCreds | null {
  const ak = (process.env.OSS_MODS_AK ?? "").trim();
  const sk = (process.env.OSS_MODS_SK ?? "").trim();
  const bucket = (process.env.OSS_MODS_BUCKET ?? "").trim();
  const endpoint = (process.env.OSS_MODS_ENDPOINT ?? "").trim();
  if ([ak, sk, bucket, endpoint].some(isPlaceholder)) return null;
  return { ak, sk, bucket, endpoint };
}

/** 键路径逐段编码，`/` 保留（我们的键只有 [A-Za-z0-9._-]，编码是防御不是必需） */
function encodeKey(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/** V1 的 StringToSign：VERB \n Content-MD5 \n Content-Type \n Expires \n CanonicalizedResource */
function sign(secret: string, stringToSign: string): string {
  return createHmac("sha1", secret).update(stringToSign, "utf8").digest("base64");
}

/**
 * 签发「上传票据」。不校验 key 归属——那是调用方（路由）与 PB 钩子（前缀守卫）的职责，
 * 本函数只负责"把这个键变成一个限时可写 URL"。
 */
export function presignPut(creds: OssCreds, key: string, contentType: string): OssTicket {
  const expiresAt = Math.floor(Date.now() / 1000) + modGlbConfig.putExpiresSec;
  const resource = `/${creds.bucket}/${key}`;
  const stringToSign = ["PUT", "", contentType, String(expiresAt), resource].join("\n");
  const signature = sign(creds.sk, stringToSign);
  const query =
    `OSSAccessKeyId=${encodeURIComponent(creds.ak)}` +
    `&Expires=${expiresAt}` +
    `&Signature=${encodeURIComponent(signature)}`;
  return {
    key,
    uploadUrl: `https://${creds.bucket}.${creds.endpoint}/${encodeKey(key)}?${query}`,
    expiresAt,
    contentType,
  };
}

/**
 * 签发「限时可读 URL」（worker 拉原始文件、玩家播放私有对象共用）。
 * V1 的 StringToSign 里只有 VERB/Content-Type/Expires/CanonicalizedResource，**不含 host**，
 * 所以理论上同一签名换个 endpoint 主机名仍成立（worker 想走内网免流量就只换 host）。
 * ⚠ 这条是算法推导、未实测——M1-c 探针里专门有一发"内网 endpoint + 公网签名"的对照，
 * 验不过就改成"内网另签一次"，别默认它成立。
 */
export function presignGet(creds: OssCreds, key: string, seconds: number): string {
  const expiresAt = Math.floor(Date.now() / 1000) + seconds;
  const resource = `/${creds.bucket}/${key}`;
  const stringToSign = ["GET", "", "", String(expiresAt), resource].join("\n");
  const signature = sign(creds.sk, stringToSign);
  const query =
    `OSSAccessKeyId=${encodeURIComponent(creds.ak)}` +
    `&Expires=${expiresAt}` +
    `&Signature=${encodeURIComponent(signature)}`;
  return `https://${creds.bucket}.${creds.endpoint}/${encodeKey(key)}?${query}`;
}

/** 对象键生成：前缀 / 申请人 uid / 随机名 + 扩展名（.glb/.stl，2026-11-15 STL 批）。
 *  uid 必须由服务端身份给出，不接受客户端传入；扩展名服务端从文件名定值，
 *  与签名 Content-Type 同源（客户端影响不到键，也影响不到类型）。 */
export function buildModKey(uid: string, nano: string, ext: string): string {
  return `${modGlbConfig.keyPrefix}/${uid}/${nano}${ext}`;
}
