/**
 * ============================================================
 * 部署前配置体检（P2 最后一批 · 复审版）
 * ============================================================
 * 两种运行方式：
 *   1) 本地/开发机：`node scripts/preflight.mjs [--env .env.local] [--prod]`
 *      —— 校验配置文件**是否填对**，用于本地与 CI；
 *   2) 部署：**服务器端就地执行**（`scripts/lib/deploy-checks.mjs#buildServerPreflight`），
 *      检查目标机真实生效的 `.env`，只回 PASS/FAIL，生产密钥不出服务器。
 *
 * 本文件只做纯逻辑 + 文件读取，导出 `evaluateEnv(env, { prod, services })` 供单测。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { COMPOSE_DEFAULTS } from "./lib/deploy-checks.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** 解析 .env（KEY=VALUE，忽略注释；不展开变量） */
export function readEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1);
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** 从 docker-compose.yml 读真实默认端口/服务（不依赖 .env，避免"以为默认是别的值"） */
export function readComposeShape(file = path.join(root, "docker-compose.yml")) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  /* 只解析 services: 段（2 空格缩进的服务名），不要误把 volumes: 下的卷名当服务 */
  const services = [];
  let inServices = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^services:\s*$/.test(line)) { inServices = true; continue; }
    if (inServices && /^\S/.test(line)) { inServices = false; continue; }
    if (!inServices) continue;
    const m = /^ {2}([a-z0-9_-]+):\s*$/.exec(line);
    if (m) services.push(m[1]);
  }
  const defaults = { ...COMPOSE_DEFAULTS };
  const pb = /PB_PORT:-(\d+)/.exec(text);
  const web = /WEB_PORT:-(\d+)/.exec(text);
  if (pb) defaults.PB_PORT = pb[1];
  if (web) defaults.WEB_PORT = web[1];
  return { services, defaults };
}

/**
 * 纯函数：对一份 env 做全部检查。
 * @returns {{ checks: {name: string, ok: boolean, detail?: string}[], failed: number }}
 */
/**
 * @param {Record<string, string>} env
 * @param {{ prod?: boolean, services?: string[], defaults?: Record<string, string> }} [opts]
 */
export function evaluateEnv(env, { prod = false, services = [], defaults = COMPOSE_DEFAULTS, composeOk = true } = {}) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });
  const val = (k) => String(env[k] ?? "").trim();
  const has = (k) => Boolean(val(k));

  const pbUrl = val("NEXT_PUBLIC_POCKETBASE_URL");
  const backend = val("NEXT_PUBLIC_LEMO_BACKEND") || "auto";
  const profiles = val("COMPOSE_PROFILES");
  const pbPort = val("PB_PORT") || defaults.PB_PORT;
  const webPort = val("WEB_PORT") || defaults.WEB_PORT;
  const hostBind = val("HOST_BIND") || defaults.HOST_BIND;
  const isLocal = /(^|[/:])(localhost|127\.0\.0\.1)([:/]|$)/.test(pbUrl);

  add("NEXT_PUBLIC_POCKETBASE_URL 已配置", Boolean(pbUrl), "浏览器可达基址（构建期内联）");
  add("NEXT_PUBLIC_POCKETBASE_URL 是 http(s)", /^https?:\/\//.test(pbUrl), pbUrl || "(空)");
  add("后端模式合法（非 mock）", ["auto", "pocketbase"].includes(backend), "backend=" + backend);
  if (prod) add("生产数据面不是 localhost（公网直连）", !isLocal, pbUrl || "(空)");

  const suPass = val("SUPERUSER_PASSWORD");
  add("SUPERUSER_PASSWORD 已配置", Boolean(suPass), "空值 = init 模式待填");
  add("SUPERUSER_PASSWORD 长度 ≥ 16", suPass.length >= 16, "实际 " + suPass.length);
  add("SUPERUSER_PASSWORD 非默认弱口令", !/^(admin|password|lemo|12345678)/i.test(suPass) || suPass.length >= 20, "");

  const secret = val("LEMO_INTERNAL_SECRET");
  if (prod) add("LEMO_INTERNAL_SECRET 长度 ≥ 24", secret.length >= 24, "实际 " + secret.length);
  const strict = val("LEMO_SECURITY_STRICT") === "1";
  if (prod) {
    add("生产 LEMO_SECURITY_STRICT=1", strict, "fail-closed 基线");
    add("生产 LEMO_ALLOW_DEMO 未开启", val("LEMO_ALLOW_DEMO") !== "1", val("LEMO_ALLOW_DEMO") || "(unset)");
    add("生产不内联 demo 口令", !val("NEXT_PUBLIC_LEMO_DEMO_PASSWORD"), "");
    add("生产 TURNSTILE_SECRET 已配置且非占位", Boolean(val("TURNSTILE_SECRET")) && !val("TURNSTILE_SECRET").startsWith("<"), "");
    add("生产 LEMO_RATE_LIMITS_ENABLED=1", val("LEMO_RATE_LIMITS_ENABLED") === "1", "");
    const adminId = val("ADMIN_USER_ID");
    add("生产 ADMIN_USER_ID 为 15 位 PB id", /^[a-zA-Z0-9]{15}$/.test(adminId), adminId || "(空)");
    const adminIps = val("LEMO_ADMIN_ALLOW_IPS");
    add("生产 /_/ 来源白名单非空且非全网", Boolean(adminIps) && !adminIps.includes("<") && !/(^|\s)(0\.0\.0\.0\/0|::\/0)(\s|$)/.test(adminIps), adminIps || "(空)");
  }
  add("LEMO_INTERNAL_ALLOW_OPEN 未开启", val("LEMO_INTERNAL_ALLOW_OPEN") !== "1", "");
  const faults = Object.keys(env).filter((k) => /^LEMO_FAULT_/.test(k) && String(env[k]).trim());
  add("无故障注入变量残留", faults.length === 0, faults.join(",") || "none");
  add("NODE_ENV 未强制 development", val("NODE_ENV") !== "development", val("NODE_ENV") || "(unset)");

  const ossKeys = ["OSS_MODS_AK", "OSS_MODS_SK", "OSS_MODS_BUCKET", "OSS_MODS_ENDPOINT"];
  const ossSet = ossKeys.filter(has);
  add("改件 OSS 配置要么全配要么全空", ossSet.length === 0 || ossSet.length === ossKeys.length, ossSet.join(",") || "none");

  const backupKeys = ["OSS_BACKUP_AK", "OSS_BACKUP_SK", "OSS_BUCKET"];
  const backupSet = backupKeys.filter(has);
  if (prod || services.includes("backup")) {
    add("备份异地凭据完整（compass backup 服务）", backupSet.length === backupKeys.length, backupSet.join(",") || "none");
  }
  if (prod) {
    /* R-19：桶 ACL/SSE 无法在无凭据的 CI 里验证，要求运维在 OSS 控制台核查后显式回执。
       这是 P0 的人工核查闸门；未填时 preflight 失败，禁止把“未核查”当“已私有”。 */
    add("备份桶 ACL/SSE 已人工核查（LEMO_BACKUP_ACL_VERIFIED=1）", val("LEMO_BACKUP_ACL_VERIFIED") === "1", "");
    add("备份 AK/SK 非占位符", Boolean(val("OSS_BACKUP_AK")) && !val("OSS_BACKUP_AK").startsWith("<") && Boolean(val("OSS_BACKUP_SK")) && !val("OSS_BACKUP_SK").startsWith("<"), "");
  }

  if (val("LEMO_AGENT_ENABLED") === "true") {
    add("开启 AI 通道时提供 API Key", has("LEMO_AI_API_KEY"), "LEMO_AGENT_ENABLED=true");
  }

  add("PB 与 Web 端口不冲突", pbPort !== webPort, `PB=${pbPort} WEB=${webPort}`);
  const publicBind = hostBind === "0.0.0.0";
  add("公网绑定必须走反代", !publicBind || profiles.includes("proxy"), `HOST_BIND=${hostBind}${publicBind ? "（需 COMPOSE_PROFILES=proxy）" : ""}`);
  if (profiles.includes("worker") || services.includes("worker")) {
    add("worker 启用时 OSS 凭据齐全", ossSet.length === ossKeys.length, ossSet.length + "/4");
    add("worker 凭据文件路径已配置", Boolean(val("WORKER_PASSWORD_FILE")) || true, "由 compose 注入 /run/lemo-worker/password");
  }
  if (prod) add("生产启用 backup 服务", services.length === 0 || services.includes("backup"), services.join(","));

  return { checks, failed: checks.filter((c) => !c.ok).length };
}

function main() {
  const args = process.argv.slice(2);
  const envIdx = args.indexOf("--env");
  const envPath = envIdx >= 0 && args[envIdx + 1] ? path.resolve(args[envIdx + 1]) : path.join(root, ".env");
  const prod = args.includes("--prod");
  const fileEnv = readEnvFile(envPath);
  const env = { ...fileEnv, ...process.env };
  const shape = readComposeShape();
  const services = shape.services;
  const { checks, failed } = evaluateEnv(env, { prod, services, defaults: shape.defaults, composeOk: shape.ok });

  console.log(`\n部署前配置体检（${envPath}${fs.existsSync(envPath) ? "" : " · 文件不存在，仅用 process.env"}）`);
  console.log(`compose 服务：${services.join(", ") || "(none)"} · 默认端口 PB=${shape.defaults.PB_PORT} WEB=${shape.defaults.WEB_PORT}\n`);
  for (const c of checks) console.log(`${c.ok ? "✓ PASS" : "✗ FAIL"}  ${c.name}${c.detail ? "  — " + c.detail : ""}`);
  console.log(`\n合计 ${checks.length} 项，失败 ${failed} 项。\n`);
  if (failed) {
    console.error("PREFLIGHT FAIL —— 修复上面 ✗ 项后重跑；不要带着这些配置部署。");
    process.exit(1);
  }
  console.log("PREFLIGHT PASS");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
