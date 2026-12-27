import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { readCode, requireValue } from "./protocol.mjs";

const cookieName = "__Host-lemo_community";
const types = new Map([
  [".js", "text/javascript; charset=utf-8"], [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"], [".woff2", "font/woff2"], [".woff", "font/woff"],
  [".svg", "image/svg+xml"], [".png", "image/png"], [".webp", "image/webp"],
  [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".avif", "image/avif"], [".ico", "image/x-icon"],
]);

export function protect(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  // 抽屉滚动锁与拖动位置需要动态样式。脚本和数据接口只加载本站。
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
}

// 启动时只收录构建目录中的常规文件。请求路径只查表，不拼接文件路径，也不跟随符号链接。
export function loadSite(publicDir) {
  const files = new Map();
  if (!publicDir) return files;
  const index = join(publicDir, "index.html");
  if (!lstatSync(index).isFile()) throw new Error("国际站缺少页面入口");
  files.set("/", { type: "text/html; charset=utf-8", body: readFileSync(index) });
  function collect(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(entry.name)) continue;
      const file = join(dir, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) collect(file, name + "/");
      const type = types.get(extname(entry.name));
      if (type && entry.isFile()) files.set(name, { type, body: readFileSync(file) });
    }
  }
  const assets = join(publicDir, "assets");
  if (lstatSync(assets, { throwIfNoEntry: false })?.isDirectory()) collect(assets, "/assets/");
  return files;
}

export async function signIn(req, res, origin, verify, store) {
  requireValue(req.method === "POST", 405, "请求方式不支持");
  const dest = req.headers["sec-fetch-dest"];
  requireValue(req.headers.origin === origin && (dest === undefined || dest === "document"),
    403, "来源站点不可用");
  let token = "";
  try {
    requireValue(req.headers.authorization === undefined);
    const session = await verify(true, await readCode(req));
    store.register(session.subject);
    token = session.token;
  } catch {
    // 有效来源重新进入失败时清除原会话，避免继续显示上一个账号的内容。
    if (!req.complete) res.setHeader("Connection", "close");
  }
  res.setHeader("Set-Cookie", cookieName + "=" + token +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + (token ? 1800 : 0));
  res.writeHead(303, { Location: token ? "/" : "/?entry=failed" }).end();
}

export function apiCredential(req, communityOrigin) {
  const { origin, cookie, authorization, "sec-fetch-site": site } = req.headers;
  requireValue((origin === communityOrigin || (req.method === "GET" && origin === undefined)) &&
    (site === undefined || site === "same-origin"), 403, "来源站点不可用");
  const prefix = cookieName + "=";
  const matches = (cookie ?? "").split(";").map(item => item.trim()).filter(item => item.startsWith(prefix));
  requireValue(authorization === undefined && matches.length === 1, 401, "请重新进入国际社区");
  return matches[0].slice(prefix.length);
}
