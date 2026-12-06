/**
 * E2E 环境隔离（P1）：所有构建/启动/子进程的 env 都从这里出。
 *
 * 目标：E2E 只可能连本机临时 PocketBase，绝不可能因为宿主 shell 里恰好
 * export 了生产 .env 而访问真实数据库、OSS/CDN、AI 或邮件通道。
 *
 * 做法：
 *   1) 丢掉宿主继承的全部 LEMO_/NEXT_PUBLIC_/OSS_/SMTP_/TURNSTILE_ 配置；
 *   2) 显式写回回环的 PB/Web 地址 + 每轮随机内部密钥 + 关闭/清空付费与外部通道；
 *   3) assertE2EIsolation() 再独立复核一遍（构建前、起服务前各调用一次）。
 */

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** 付费/外部通道与可影响构建产物的键：E2E 一律置空 */
export const DISABLED_KEYS = [
  "LEMO_AI_API_KEY",
  "LEMO_AI_BASE_URL",
  "LEMO_AI_MODEL",
  "OSS_MODS_AK",
  "OSS_MODS_SK",
  "OSS_MODS_BUCKET",
  "OSS_MODS_ENDPOINT",
  "OSS_BACKUP_AK",
  "OSS_BACKUP_SK",
  "OSS_BUCKET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USERNAME",
  "SMTP_PASSWORD",
  "SMTP_TLS",
  "TURNSTILE_SECRET",
  "TURNSTILE_SITE_KEY",
  "NEXT_PUBLIC_ASSETS_BASE",
  "NEXT_PUBLIC_ASSET_PREFIX",
];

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
  if (!isLoopbackUrl(pbUrl)) throw new Error(`E2E 只允许回环 PocketBase 地址：${pbUrl}`);
  if (!isLoopbackUrl(webUrl)) throw new Error(`E2E 只允许回环 Web 地址：${webUrl}`);
  if (!internalSecret || internalSecret.length < 24) throw new Error("E2E 内部密钥每轮随机且至少 24 字符");

  /** @type {Record<string, string | undefined>} */
  const env = { ...base };
  for (const key of Object.keys(env)) {
    if (/^(LEMO_|NEXT_PUBLIC_|OSS_|SMTP_|TURNSTILE_)/.test(key)) delete env[key];
  }
  Object.assign(env, {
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
 * @param {Record<string, string | undefined>} env
 */
export function assertE2EIsolation(env) {
  const problems = [];
  if (env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase") {
    problems.push("NEXT_PUBLIC_LEMO_BACKEND 必须是 pocketbase（E2E 只测真实后端）");
  }
  for (const key of ["NEXT_PUBLIC_POCKETBASE_URL", "LEMO_PB_SERVER_URL", "LEMO_VERIFY_URL"]) {
    if (!isLoopbackUrl(env[key])) problems.push(`${key} 必须是回环地址（实际：${env[key] ?? "空"}）`);
  }
  if (!env.LEMO_INTERNAL_SECRET || env.LEMO_INTERNAL_SECRET.length < 24) {
    problems.push("LEMO_INTERNAL_SECRET 必须是本轮随机密钥（≥24）");
  }
  if (env.LEMO_AGENT_ENABLED !== "false") problems.push("LEMO_AGENT_ENABLED 必须为 false");
  if (env.LEMO_MOD_DELIVERY !== "presigned") problems.push("LEMO_MOD_DELIVERY 必须为 presigned（不触 CDN 鉴权）");
  if (!env.LEMO_E2E_DIST_DIR || env.LEMO_E2E_DIST_DIR === ".next") {
    problems.push("LEMO_E2E_DIST_DIR 必须是隔离构建目录（不能是 .next）");
  }
  for (const key of DISABLED_KEYS) {
    if (String(env[key] ?? "") !== "") problems.push(`${key} 必须为空（实际：${env[key]}）`);
  }
  if (problems.length) throw new Error("E2E 环境隔离校验失败：\n- " + problems.join("\n- "));
  return true;
}
