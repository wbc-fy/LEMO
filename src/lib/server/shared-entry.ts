import { accountMode } from "@lemo/auth/edition";
import { createHash, randomBytes } from "node:crypto";

// 两个 Next 路由可能分属不同编译块。仅在当前实例短暂交接，不保存账号或 PB 令牌。
// 重启或跨进程找不到待领项时不签发凭据，短码最终由 PB 单次消费。
type Pending = { code: string; expires: number };
type Entries = { pending: Map<string, Pending>; seen: Set<string> };
const scope = globalThis as typeof globalThis & { lemoSharedEntries?: Entries };
const lifetime = 60;
const name = "__Host-lemo_shared_entry";
const formPath = "/sso";
const claimPath = "/api/lemo/shared-entry";

function sites() {
  if (accountMode(
    process.env.NEXT_PUBLIC_LEMO_EDITION,
    process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT,
    process.env.NEXT_PUBLIC_LEMO_BACKEND,
  ) !== "paired") return;
  const from = process.env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN;
  const to = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
  const site = process.env.NEXT_PUBLIC_POCKETBASE_URL;
  const tools = process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL;
  if (!from || !to || !site || !tools || site === tools || site === from || tools === to) return;
  const local = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(from) && /^http:\/\/localhost:[1-9]\d{0,4}$/.test(to);
  if (!local && (from !== "https://lemo67.com" || to !== "https://lemo67.net")) return;
  if (![from, to, site, tools].every(value => URL.parse(value)?.origin === value)) return;
  if (![site, tools].every(value => local ? /^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(value)
    : value.startsWith("https://"))) return;
  return { from, to: new URL(to), savedKey: "lemo.shared.v1:" + site + ":" + tools };
}

function cookieName(proof: string) {
  return name + "_" + createHash("sha256").update(proof).digest("hex").slice(0, 32);
}

function response(status: number, proof?: string, code?: string) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  if (proof) headers.set("Set-Cookie",
    `${cookieName(proof)}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`);
  return code ? Response.json({ code }, { status, headers }) : new Response(null, { status, headers });
}

// 只有顶层表单响应能写入当前标签页。凭据各自随机，短码不进入页面、存储或 URL。
// 不用 303 直接回首页，否则其他标签页也能用全站 Cookie 抢先领取。
function handoff(proof: string, handle: string, savedKey: string) {
  const nonce = randomBytes(18).toString("base64");
  const headers = response(200).headers;
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy",
    `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Set-Cookie",
    `${cookieName(proof)}=${handle}; Max-Age=${lifetime}; Path=/; HttpOnly; Secure; SameSite=Strict`);
  const key = JSON.stringify(savedKey).replaceAll("<", "\\u003c");
  return new Response(`<!doctype html><meta charset="utf-8"><title>正在进入乐模</title>
<script nonce="${nonce}">try{
  sessionStorage.removeItem(${key});
  sessionStorage.setItem("lemo.shared.entry.v1","${proof}");
  location.replace("/");
}catch{document.title="请允许会话存储后重新进入"}</script>
<noscript>请启用 JavaScript 后重新进入。</noscript>`, { headers });
}

// 边读边限长，不信任 Content-Length。领取证明也只通过同源请求体传递。
async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  let form = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (form.length + value.length > limit) {
        void reader.cancel().catch(() => {});
        return;
      }
      form += String.fromCharCode(...value);
    }
    return form;
  } finally { reader.releaseLock(); }
}

export async function sharedEntry(request: Request, path: typeof formPath | typeof claimPath) {
  const config = sites();
  if (!config) return response(404);
  if (request.method !== "POST") return response(405);
  const { from, to } = config;
  const h = request.headers;
  const url = new URL(request.url);
  const receive = path === formPath;
  // Next 可能使用内部容器地址。此时仍须同时收到一致的外部 Host 和协议，不据此构造跳转。
  const forwarded = h.get("x-forwarded-host") === to.host && h.get("x-forwarded-proto") === to.protocol.slice(0,-1);
  if (url.origin !== to.origin && !forwarded) return response(403);
  if (h.get("host") !== to.host || (h.has("x-forwarded-host") && h.get("x-forwarded-host") !== to.host) ||
      (h.get("x-forwarded-proto") ?? url.protocol.slice(0,-1)) !== to.protocol.slice(0,-1) ||
      h.get("origin") !== (receive ? from : to.origin) || h.has("authorization") ||
      h.get("sec-fetch-site") !== (receive ? "cross-site" : "same-origin") ||
      h.get("sec-fetch-mode") !== (receive ? "navigate" : "same-origin") ||
      h.get("sec-fetch-dest") !== (receive ? "document" : "empty")) return response(403);
  if (url.pathname !== path || url.search || url.hash || h.has("content-encoding") ||
      (h.has("content-length") && !(receive ? ["53"] : ["0","64"]).includes(h.get("content-length")!))) return response(400);
  const entries: Entries = scope.lemoSharedEntries ??= { pending: new Map(), seen: new Set() };
  if (receive) {
    if (!/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(h.get("content-type") ?? "")) return response(400);
    const form = await readBody(request, 53).catch(() => undefined);
    if (!form || !/^code=[a-zA-Z0-9]{48}$/.test(form)) return response(400);
    const code = form.slice(5);
    const digest = createHash("sha256").update(code).digest("hex");
    if (entries.seen.has(digest)) return response(409);
    if (entries.seen.size >= 1024) return response(503);
    const handle = randomBytes(32).toString("hex");
    const proof = randomBytes(32).toString("hex");
    const key = proof + handle;
    entries.seen.add(digest);
    entries.pending.set(key, { code, expires: Date.now() + lifetime * 1000 });
    setTimeout(() => {
      entries.pending.delete(key);
      entries.seen.delete(digest);
    }, lifetime * 1000).unref();
    return handoff(proof, handle, config.savedKey);
  }

  const proof = await readBody(request, 64).catch(() => undefined);
  // 普通刷新不消费、不清理任何标签页的交接。带证明时，缺 Cookie 也绝不能恢复旧账号。
  if (proof === "") return response(204);
  if (!proof || !/^[a-f0-9]{64}$/.test(proof)) return response(400);
  const target = cookieName(proof);
  const cookies = (h.get("cookie") ?? "").split(";").map(item => item.trim())
    .filter(item => item.split("=",1)[0].trim() === target);
  if (!cookies.length) return response(401, proof);
  const handle = cookies[0].slice(target.length + 1);
  if (cookies.length !== 1 || !cookies[0].startsWith(target + "=") || !/^[a-f0-9]{64}$/.test(handle)) return response(400, proof);
  const key = proof + handle;
  const pending = entries.pending.get(key);
  entries.pending.delete(key);
  if (!pending || pending.expires <= Date.now()) return response(401, proof);
  return response(200, proof, pending.code);
}
