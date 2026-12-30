/**
 * E2E 环境隔离（P1 / 复审收尾）：所有构建/启动/子进程的 env 都从这里出。
 *
 * 目标：E2E 只可能连本轮临时 PocketBase，绝不可能因为宿主 shell / 本地 .env
 * 带着生产配置而访问真实数据库、OSS/CDN、AI、邮件或外部验证服务。
 *
 * 三层：
 *   1) sanitizeE2EEnv：丢掉宿主继承的全部外部配置，写回回环地址 + 每轮随机内部密钥；
 *   2) __NEXT_PROCESSED_ENV=true：让 Next 的 loadEnvConfig 跳过 .env* 文件读取
 *      （含 .env.local / .env.production / .env.vault），本地生产配置进不了构建；
 *   3) assertE2EIsolation：独立复核，错误只报键名，不回显任何凭据/地址值。
 */

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** 付费/外部通道与可影响构建产物的键：E2E 一律置空 */
export const DISABLED_KEYS = [
  "LEMO_AI_API_KEY",
  "LEMO_AI_BASE_URL",
  "LEMO_AI_PROVIDER",
  "LEMO_AI_MODEL",
  "LEMO_AI_FALLBACK_MODEL",
  "R2_ENDPOINT", "R2_MODS_BUCKET", "R2_MODS_AK", "R2_MODS_SK",
  "R2_MEDIA_BUCKET", "R2_MEDIA_PUBLIC_URL", "R2_MEDIA_AK", "R2_MEDIA_SK",
  "R2_BACKUP_ENDPOINT", "R2_BUCKET", "R2_BACKUP_AK", "R2_BACKUP_SK",
  "CF_PURGE_TOKEN", "CF_ZONE_ID", "NEXT_PUBLIC_LEMO_MEDIA",
  "OSS_MODS_AK",
  "OSS_MODS_SK",
  "OSS_MODS_BUCKET",
  "OSS_MODS_ENDPOINT",
  "OSS_MODS_INTERNAL_ENDPOINT",
  "OSS_BACKUP_AK",
  "OSS_BACKUP_SK",
  "OSS_BACKUP_ENDPOINT",
  "OSS_BUCKET",
  "CDN_MODS_BASE",
  "CDN_MODS_AUTH_KEY",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USERNAME",
  "SMTP_PASSWORD",
  "SMTP_TLS",
  "SMTP_AUTH_METHOD",
  "TURNSTILE_SECRET",
  "NEXT_PUBLIC_TURNSTILE_SITEKEY",
  "NEXT_PUBLIC_LEMO_OPERATOR",
  "NEXT_PUBLIC_ASSETS_BASE",
  "NEXT_PUBLIC_ASSET_PREFIX",
  "DOTENV_KEY",
];

/** 外部服务键族：assert 时逐个复核（新键只要落进这些前缀就不许带值） */
const EXTERNAL_KEY = /^(?:NEXT_PUBLIC_(?:ASSETS_BASE|ASSET_PREFIX|TURNSTILE_SITEKEY|PHOTO_)|PHOTO_|LEMO_AI_|R2_|CF_|OSS_|CDN_|SMTP_|TURNSTILE_|DOTENV_KEY$)/;

/** @param {string | undefined} value */
export function isLoopbackUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return false;
    return LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * 从宿主环境生成 E2E 专用 env。
 * @param {Record<string, string | undefined>} base
 * @param {{ pbUrl: string, webUrl: string, internalSecret: string, distDir?: string }} options
 * @returns {Record<string, string | undefined>}
 */
export function sanitizeE2EEnv(base, { pbUrl, webUrl, internalSecret, distDir = ".e2e-next" }) {
  if (!isLoopbackUrl(pbUrl)) throw new Error("E2E 只允许回环 PocketBase 地址（拒绝非回环值）");
  if (!isLoopbackUrl(webUrl)) throw new Error("E2E 只允许回环 Web 地址（拒绝非回环值）");
  if (!internalSecret || internalSecret.length < 24) throw new Error("E2E 内部密钥每轮随机且至少 24 字符");

  /** @type {Record<string, string | undefined>} */
  const env = { ...base };
  for (const key of Object.keys(env)) {
    if (/^(?:npm_(?:config|package_config)_)?(?:PWDEBUG|PW_TEST_CONNECT_WS_ENDPOINT|PLAYWRIGHT_HTML_OPEN|PW_TEST_HTML_REPORT_OPEN)$/i.test(key))
      delete env[key];
  }
  delete env.E2E_COMMUNITY_URL;
  delete env.E2E_SITE_PB;
  env.PLAYWRIGHT_HTML_OPEN = "never";
  env.PW_TEST_HTML_REPORT_OPEN = "never";
  for (const key of Object.keys(env)) {
    if (/^(LEMO_|NEXT_PUBLIC_|PHOTO_|R2_|CF_|OSS_|SMTP_|TURNSTILE_|CDN_)/.test(key) || key === "DOTENV_KEY") delete env[key];
  }
  Object.assign(env, {
    // 关键：Next 的 loadEnvConfig 看到该标记会直接跳过 .env* 文件读取
    __NEXT_PROCESSED_ENV: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
    NEXT_PUBLIC_POCKETBASE_URL: pbUrl,
    LEMO_PB_SERVER_URL: pbUrl,
    LEMO_INTERNAL_SECRET: internalSecret,
    LEMO_INTERNAL_ALLOW_OPEN: "1",
    LEMO_VERIFY_URL: `${webUrl}/api/turnstile/verify`,
    LEMO_AGENT_ENABLED: "false",
    LEMO_MOD_DELIVERY: "presigned",
    LEMO_E2E_DIST_DIR: distDir,
  });
  for (const key of DISABLED_KEYS) env[key] = "";
  return env;
}

/**
 * 对最终 env 再做一次硬校验；任何一项不满足都不允许启动 E2E。
 * 错误信息只报键名/状态，绝不回显凭据或外部地址值。
 * @param {Record<string, string | undefined>} env
 */
export function assertE2EIsolation(env) {
  const problems = [];
  if (env.__NEXT_PROCESSED_ENV !== "true") {
    problems.push("__NEXT_PROCESSED_ENV 必须为 true（阻止 Next 读取本地 .env* 文件）");
  }
  if (env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase") {
    problems.push("NEXT_PUBLIC_LEMO_BACKEND 必须是 pocketbase（E2E 只测真实后端）");
  }
  for (const key of ["NEXT_PUBLIC_POCKETBASE_URL", "LEMO_PB_SERVER_URL", "LEMO_VERIFY_URL"]) {
    if (!isLoopbackUrl(env[key])) problems.push(`${key} 必须是回环地址`);
  }
  const cnTools = env.NEXT_PUBLIC_LEMO_EDITION === "cn" && env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1" &&
    env.E2E_SHARED_ACCOUNT === "1" && env.E2E_EDITIONS === "1" && !env.NEXT_PUBLIC_LEMO_TOOL_PB_URL &&
    !!env.E2E_COMMUNITY_URL && env.NEXT_PUBLIC_POCKETBASE_URL === env.LEMO_PB_SERVER_URL;
  if (!cnTools && (env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT || env.NEXT_PUBLIC_LEMO_TOOL_PB_URL)) {
    const tool = env.NEXT_PUBLIC_LEMO_TOOL_PB_URL;
    if (env.E2E_SHARED_ACCOUNT !== "1" || env.E2E_EDITIONS !== "1" ||
        env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT !== "1" || env.NEXT_PUBLIC_LEMO_EDITION !== "legacy" ||
        !tool || !isLoopbackUrl(tool) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(tool) ||
        tool === env.NEXT_PUBLIC_POCKETBASE_URL || !env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN || !env.E2E_COMMUNITY_URL)
      problems.push("共享账号只允许两台独立的回环 PB");
  }
  if (env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN && (env.E2E_EDITIONS !== "1" ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN)))
    problems.push("国内站返回地址必须是本轮回环地址");
  for (const key of ["E2E_COMMUNITY_URL", "NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN"]) {
    if (env[key] && (!isLoopbackUrl(env[key]) || !/^http:\/\/localhost:\d{1,5}$/.test(env[key]) ||
        env.E2E_EDITIONS !== "1" || env[key] !== env.E2E_COMMUNITY_URL ||
        env[key] !== env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN)) problems.push(key + " 只允许本轮国际站回环地址");
  }
  if (!env.LEMO_INTERNAL_SECRET || env.LEMO_INTERNAL_SECRET.length < 24) {
    problems.push("LEMO_INTERNAL_SECRET 必须是本轮随机密钥（≥24）");
  }
  if (env.LEMO_AGENT_ENABLED !== "false") problems.push("LEMO_AGENT_ENABLED 必须为 false");
  if (env.LEMO_MOD_DELIVERY !== "presigned") problems.push("LEMO_MOD_DELIVERY 必须为 presigned（不触 CDN 鉴权）");
  if (!env.LEMO_E2E_DIST_DIR || env.LEMO_E2E_DIST_DIR === ".next") {
    problems.push("LEMO_E2E_DIST_DIR 必须是隔离构建目录（不能是 .next）");
  }
  for (const key of Object.keys(env)) {
    if (!EXTERNAL_KEY.test(key)) continue;
    if (key === "LEMO_AGENT_ENABLED" || key === "LEMO_MOD_DELIVERY") continue;
    if (String(env[key] ?? "") !== "") problems.push(`${key} 必须为空（外部服务配置不得进入 E2E）`);
  }
  if (problems.length) throw new Error("E2E 环境隔离校验失败：\n- " + problems.join("\n- "));
  return true;
}
