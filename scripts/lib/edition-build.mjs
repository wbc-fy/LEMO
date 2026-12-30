// 仅把浏览器本来可见的值用于国内网页构建，不能把服务端桥接凭据交给镜像。
const keys = [
  "NEXT_PUBLIC_POCKETBASE_URL", "NEXT_PUBLIC_LEMO_BACKEND", "NEXT_PUBLIC_LEMO_OPERATOR",
  "NEXT_PUBLIC_TURNSTILE_SITEKEY", "NEXT_PUBLIC_ASSETS_BASE", "NEXT_PUBLIC_ASSET_PREFIX",
  "NEXT_PUBLIC_PHOTO_CDN", "NEXT_PUBLIC_PHOTO_UPLOAD", "LEMO_EDITION", "LEMO_COMMUNITY_ORIGIN", "LEMO_SHARED_ACCOUNT",
];

// 先由服务器的 Compose 处理引号、注释和变量插值。旧版部署也能在更新源码前读取新开关。
export const readBuildSettings =
  "docker compose config --environment | grep -E '^(" + keys.join("|") + ")='";

/** @param {string} output */
export function webBuildSettings(output) {
  /** @type {Record<string, string>} */
  const pub = {};
  for (const line of output.split(/\r?\n/)) {
    const i = line.indexOf("=");
    const name = line.slice(0, i);
    if (i < 1 || !keys.includes(name)) continue;
    const key = name.startsWith("LEMO_") ? "NEXT_PUBLIC_" + name : name;
    pub[key] = line.slice(i + 1).trim();
  }
  pub.NEXT_PUBLIC_LEMO_EDITION ||= "legacy";
  pub.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN ||= "";
  if (!["legacy", "cn"].includes(pub.NEXT_PUBLIC_LEMO_EDITION))
    throw Error("国内网页的 LEMO_EDITION 只能是 legacy 或 cn");
  if (pub.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN && pub.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN !== "https://lemo67.net")
    throw Error("LEMO_COMMUNITY_ORIGIN 须留空或使用国际站正式源");
  if (!["0", "1"].includes(pub.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT ?? "0"))
    throw Error("共享账号开关无效");
  if (pub.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1" &&
      (pub.NEXT_PUBLIC_LEMO_EDITION !== "cn" || pub.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase"))
    throw Error("国内配对构建须选用工具站和 PocketBase");
  if (pub.NEXT_PUBLIC_PHOTO_UPLOAD === "1" && !pub.NEXT_PUBLIC_PHOTO_CDN)
    throw Error("启用照片直传须同时配置 NEXT_PUBLIC_PHOTO_CDN");
  return pub;
}
