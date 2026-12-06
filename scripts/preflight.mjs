/**
 * ============================================================
 * 部署前配置体检（P2 最后一批 · 部署可靠性）
 * ============================================================
 * 用法：
 *   node scripts/preflight.mjs                 # 读取仓库根 .env（缺失则只看 process.env）
 *   node scripts/preflight.mjs --env .env.production --prod
 *
 * 设计：
 *   - **只读**：不修改 .env、不连数据库、不部署；
 *   - 输出每条检查的 PASS/FAIL + 原因，任一 FAIL → exit 1（部署脚本据此中止）；
 *   - `--prod` 额外要求：不允许 localhost 数据面、不允许 mock 后端、
 *     不允许故障注入/开发放行开关残留。
 *
 * 为什么要有这一步：这些错配都不会让容器启动失败，只会在上线后表现成
 *   「登录 401」「额度路由 500」「搜索全是假数据」「上传 503」，排查成本极高。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const envPath = (() => {
  const i = args.indexOf("--env");
  if (i >= 0 && args[i + 1]) return path.resolve(args[i + 1]);
  return path.join(root, ".env");
})();
const prod = args.includes("--prod");

/** 解析 .env（KEY=VALUE，忽略注释与空行；不展开变量） */
function readEnv(file) {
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

const fileEnv = readEnv(envPath);
const env = { ...fileEnv, ...process.env };

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
const present = (key) => Boolean(String(env[key] ?? "").trim());
const value = (key) => String(env[key] ?? "").trim();

/* ---------- 1. 数据面与后端模式 ---------- */
const pbUrl = value("NEXT_PUBLIC_POCKETBASE_URL");
check("NEXT_PUBLIC_POCKETBASE_URL 已配置", Boolean(pbUrl), "浏览器可达的 PocketBase 基址（构建期内联）");
check("NEXT_PUBLIC_POCKETBASE_URL 是 http(s) 地址", /^https?:\/\//.test(pbUrl), pbUrl || "(空)");
const backend = value("NEXT_PUBLIC_LEMO_BACKEND") || "auto";
check("NEXT_PUBLIC_LEMO_BACKEND 不是 mock", backend !== "mock", "backend=" + backend);

if (prod) {
  const local = /(^|[/:])(localhost|127\.0\.0\.1)([:/]|$)/.test(pbUrl);
  check("生产数据面不得指向 localhost", !local, pbUrl || "(空)");
}

/* ---------- 2. 超管口令与内部密钥 ---------- */
const suPass = value("SUPERUSER_PASSWORD");
check("SUPERUSER_PASSWORD 已配置", Boolean(suPass), "空值 = init 模式生成，部署前必须已填");
check("SUPERUSER_PASSWORD 长度 ≥ 16", suPass.length >= 16, "实际 " + suPass.length);
check(
  "SUPERUSER_PASSWORD 不是默认口令",
  !/^(admin|password|lemo|12345678)/i.test(suPass) || suPass.length >= 20,
  "生产禁用弱口令"
);

const internalSecret = value("LEMO_INTERNAL_SECRET");
const allowOpen = value("LEMO_INTERNAL_ALLOW_OPEN");
if (prod) {
  check("LEMO_INTERNAL_SECRET 已配置（生产必配）", internalSecret.length >= 24, "长度 " + internalSecret.length + "（建议 ≥ 32）");
  check("LEMO_INTERNAL_ALLOW_OPEN 未开启", !allowOpen, "开发放行开关不得进生产");
} else {
  check("内部密钥或开发放行至少配一项", internalSecret.length >= 24 || Boolean(allowOpen), "本地可留空");
}

/* ---------- 3. 故障注入与调试开关 ---------- */
const faultKeys = Object.keys(env).filter((k) => /^LEMO_FAULT_/.test(k) && String(env[k]).trim());
check("无故障注入变量残留", faultKeys.length === 0, faultKeys.join(",") || "none");
check("NODE_ENV 未强制 development", value("NODE_ENV") !== "development", value("NODE_ENV") || "(unset)");

/* ---------- 4. 对象存储与备份 ---------- */
const ossKeys = ["OSS_MODS_AK", "OSS_MODS_SK", "OSS_MODS_BUCKET", "OSS_MODS_ENDPOINT"];
const ossSet = ossKeys.filter(present);
check("改件 OSS 配置要么全配要么全空", ossSet.length === 0 || ossSet.length === ossKeys.length, ossSet.join(",") || "none");

const backupKeys = ["OSS_BACKUP_AK", "OSS_BACKUP_SK", "OSS_BUCKET"];
const backupSet = backupKeys.filter(present);
check("备份 OSS 配置完整", backupSet.length === 0 || backupSet.length === backupKeys.length, backupSet.join(",") || "none");
if (prod) check("生产配置了异地备份凭据", backupSet.length === backupKeys.length, backupSet.join(",") || "none");

/* ---------- 5. AI 通道 ---------- */
if (value("LEMO_AGENT_ENABLED") === "true") {
  check("开启 AI 通道时提供了 API Key", present("LEMO_AI_API_KEY"), "LEMO_AGENT_ENABLED=true");
}

/* ---------- 6. 反代与端口 ---------- */
check("HOST_BIND 默认回环（公网流量走 Caddy）", value("HOST_BIND") !== "0.0.0.0" || value("COMPOSE_PROFILES").includes("proxy"), "HOST_BIND=" + (value("HOST_BIND") || "unset"));
check("PB 端口与 Web 端口不同", value("PB_PORT") !== value("WEB_PORT") || !value("PB_PORT"), "PB_PORT=" + (value("PB_PORT") || "8090") + " WEB_PORT=" + (value("WEB_PORT") || "3000"));

/* ---------- 输出 ---------- */
console.log(`\n部署前配置体检（${envPath}${fs.existsSync(envPath) ? "" : " · 文件不存在，仅用 process.env"}）\n`);
for (const r of results) {
  console.log(`${r.ok ? "✓ PASS" : "✗ FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n合计 ${results.length} 项，失败 ${failed.length} 项。\n`);
if (failed.length) {
  console.error("PREFLIGHT FAIL —— 修复上面 ✗ 项后重跑；不要带着这些配置部署。");
  process.exit(1);
}
console.log("PREFLIGHT PASS");
