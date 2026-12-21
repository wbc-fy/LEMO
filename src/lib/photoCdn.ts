import { createHash } from "node:crypto";

// 只在服务端使用。来源与目录均来自部署配置，调用方只能指定账本 ID 和档位。
export function photoBase() {
  const base = process.env.NEXT_PUBLIC_PHOTO_CDN;
  if (!base || !/^https:\/\/[a-z0-9.-]+\/[a-z0-9-]+$/.test(base) ||
      !process.env.PHOTO_PREFIX || new URL(base).pathname !== "/" + process.env.PHOTO_PREFIX) return null;
  return base;
}

export function photoSigningKey() {
  const key = process.env.PHOTO_CDN_KEY;
  return key && /^[a-zA-Z0-9]{6,128}$/.test(key) ? key : null;
}

// 阿里云 A 方式：控制台已配置 1800 秒，签发端不再叠加有效期。
export function signPhoto(url: URL, key: string, now = Date.now()) {
  const stamp = Math.floor(now / 1000) + "-0-0";
  const digest = createHash("md5").update(url.pathname + "-" + stamp + "-" + key).digest("hex");
  return url.href + "?auth_key=" + stamp + "-" + digest;
}
