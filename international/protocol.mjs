// 浏览器和签发端的边界校验。只接受社区专用编号，不接受国内账号、角色声明或登录态。
export class Failure extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireValue(ok, status = 400, message = "请检查提交的内容") {
  if (!ok) throw new Failure(status, message);
}

function serviceOrigin(value) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (value !== url.origin || !(loopback ? url.protocol === "http:" && url.port : url.protocol === "https:")) {
    throw new Error("站点和签发端必须为 HTTPS 源地址，回环调试可用 HTTP");
  }
  return url;
}

export function checkOrigins(origin, communityOrigin, issuer) {
  const web = serviceOrigin(origin);
  const community = serviceOrigin(communityOrigin);
  const pb = serviceOrigin(issuer);
  // 回环调试也要跨主机，避免两个站点共享 Cookie。不可用测试端替代生产链中的任一端。
  const production = origin === "https://lemo67.com" && communityOrigin === "https://lemo67.net" &&
    issuer === "https://api.lemo67.com";
  const local = web.protocol === "http:" && web.hostname === "127.0.0.1" &&
    community.protocol === "http:" && community.hostname === "localhost" && pb.protocol === "http:";
  if (!production && !local) throw new Error("国内站、国际站和签发端配置不匹配");
}

export function isSubject(value) {
  return typeof value === "string" && /^[a-zA-Z0-9]{32}$/.test(value);
}

function isTicket(value) {
  return typeof value === "string" && /^[a-zA-Z0-9]{48}$/.test(value);
}

export function makeBridge(issuer, secret) {
  const base = serviceOrigin(issuer).origin;
  if (typeof secret !== "string" || !/^[!-~]{32,256}$/.test(secret) || /[<>]/.test(secret)) {
    throw new Error("请配置仅用于社区换票和验票的随机密钥");
  }

  // 会话状态以国内即时判定为准。网络异常或凭证失效时一律拒绝，不缓存角色。
  let inFlight = 0;
  return async (exchange, credential, { recipient, author, discussion, web, signout, signal, requirePauseStatus = false } = {}) => {
    requireValue(isTicket(credential), 401, "请重新进入国际社区");
    requireValue(inFlight < 64, 503, "社区繁忙，请稍后再试");
    inFlight++;
    try {
      const res = await fetch(base + "/api/lemo/international/" + (exchange ? "exchange" : "check"), {
        method: "POST",
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json", "X-Lemo-Bridge": secret },
        body: JSON.stringify(exchange ? { code: credential } :
          { token: credential, recipient, author, discussion, web, signout }),
      });
      if (!res.ok) {
        await res.body?.cancel();
        if (res.status === 429) throw new Failure(429, "操作过于频繁，请稍后重试");
        if ([400, 401, 403, 404].includes(res.status)) throw new Failure(401, "请重新进入国际社区");
        throw new Failure(503, "暂时无法核验社区权限");
      }
      const data = await res.json();
      requireValue(isSubject(data?.subject) && typeof data.admin === "boolean" &&
        (!exchange || isTicket(data.token)), 503, "无法确认社区权限");
      const actor = { subject: data.subject, admin: data.admin };
      // 白名单输出，防止签发端未来增加字段时意外转发。
      if (exchange) {
        actor.token = data.token;
      } else {
        // 新图文读取须有明确状态。此选项只约束本地验票结果，不送往签发端。
        requireValue((!requirePauseStatus && data.paused === undefined) || typeof data.paused === "boolean",
          503, "无法确认社区状态");
        actor.paused = data.paused === true;
        if (recipient !== undefined) actor.allowed = data.allowed === true;
        if (author !== undefined && data.publishable === true) actor.approvedAuthor = author;
        if (discussion) {
          const valid = new Set(Array.isArray(data.validParents) ? data.validParents : []);
          actor.discussion = {
            kind: discussion.kind, target: discussion.target,
            validParents: (discussion.oldParents ?? []).filter(parent => valid.has(parent)),
            visible: data.visible === true, owner: data.owner === true,
            closed: data.closed !== undefined && data.closed !== false,
          };
        }
        if (web) {
          requireValue(isTicket(data.webCode), 503, "无法确认站点授权");
          actor.webCode = data.webCode;
        }
      }
      return actor;
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(503, "暂时无法核验社区权限");
    } finally {
      inFlight--;
    }
  };
}

async function readText(req, contentType, limit) {
  requireValue(req.headers["content-type"]?.split(";")[0].trim().toLowerCase() === contentType,
    415, "不支持该提交格式");
  const chunks = [];
  let size = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    requireValue(size <= limit, 413, "提交内容过长");
    chunks.push(part);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Failure(400, "请使用 UTF-8");
  }
}

export async function readCode(req) {
  const form = new URLSearchParams(await readText(req, "application/x-www-form-urlencoded", 512));
  requireValue(form.size === 1 && isTicket(form.get("code")));
  return form.get("code");
}

export async function readJson(req) {
  const text = await readText(req, "application/json", 16384);
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // 使用统一的参数错误响应，不回显用户提交的原文。
  }
  throw new Failure(400, "请提交 JSON 对象");
}

export function textField(value, limit) {
  requireValue(typeof value === "string" && value.trim().length > 0 &&
    value.trim().length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value) &&
    value.isWellFormed(), 400, "请输入 1 到 " + limit + " 字的文本");
  return value.trim();
}
