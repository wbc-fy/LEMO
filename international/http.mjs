import { readCode, requireValue } from "./protocol.mjs";

const cookieName = "__Host-lemo_community";
export function setCommunityCookie(res, token = "") {
  res.setHeader("Set-Cookie", cookieName + "=" + token +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + (token ? 1800 : 0));
}

export function protect(res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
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
  setCommunityCookie(res, token);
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
