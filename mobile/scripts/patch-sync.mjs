import fs from "node:fs";
import path from "node:path";

/**
 * cap sync 会重新生成 Cordova 兼容的 res/xml/config.xml（默认 access origin="*"）。
 * Capacitor 实际导航白名单由 capacitor.config.ts 的 server.allowNavigation 决定，
 * 但把这个生成文件也收紧，避免静态审计/旧 Cordova 插件误用通配符。
 */
const origin = process.env.LEMO_APP_TARGET === "global" ? "https://lemo67.net" : "https://lemo67.com";
const root = process.cwd();
const configPath = path.join(root, "android", "app", "src", "main", "res", "xml", "config.xml");
if (fs.existsSync(configPath)) {
  const xml = fs.readFileSync(configPath, "utf8");
  const next = xml.replace(/<access\s+origin="[^"]*"\s*\/>/, `<access origin="${origin}" />`);
  if (next !== xml) fs.writeFileSync(configPath, next, "utf8");
}

const capConfigPath = path.join(root, "android", "app", "src", "main", "assets", "capacitor.config.json");
if (!fs.existsSync(capConfigPath)) {
  console.error("[mobile] 缺少 capacitor.config.json，请先执行 cap sync。");
  process.exit(1);
}
const cap = JSON.parse(fs.readFileSync(capConfigPath, "utf8"));
if (!cap.server?.url || new URL(cap.server.url).origin !== origin) {
  console.warn(`[mobile] 当前加载地址：${cap.server?.url}（仅开发联调可指向本机）`);
}
// 只改 sync 的产物，源模板与离线重试逻辑共用。
for (const page of ["index.html", "offline.html"]) {
  const file = path.join(path.dirname(capConfigPath), "public", page);
  const html = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, html.replaceAll("https://lemo67.com", origin));
}
console.log("[mobile] sync 后检查完成");
