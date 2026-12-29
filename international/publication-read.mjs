import { createHash } from "node:crypto";
import { apiCredential } from "./http.mjs";
import { isSubject, readJson, requireValue } from "./protocol.mjs";
import { validAuthority } from "./publication-visibility.mjs";

const interactions = new Map([
  ["/v1/publication-like", ["id", "toggle"]],
  ["/v1/publication-favorite", ["id", "toggle"]],
  ["/v1/publication-favorites", ["page", "perPage"]],
  ["/v1/publication-flag", ["id", "body"]],
  ["/v1/publication-engagement", ["id", "comment"]],
  ["/v1/publication-reaction", ["id", "comment", "emoji"]],
  ["/v1/publication-remove", ["id", "comment"]],
  ["/v1/publication-report", ["id", "comment", "body"]],
]);
const fields = new Map([
  ...interactions,
  ["/v1/publication-notifications", ["before", "event", "through"]],
  ["/v1/publication-query", ["query"]],
  ["/v1/publication-detail", ["id"]],
  ["/v1/publication-image", ["id", "slot"]],
  ["/v1/publication-discussion", ["id", "page", "perPage"]],
  ["/v1/publication-reply", ["id", "body", "parent", "replyTo"]],
]);
export const publicationPaths = [...fields.keys()];

export function sessionRevision(token) {
  return createHash("sha256").update("lemo-web-session:" + token).digest("hex").slice(0, 32);
}

// 仅由创建服务时显式传入的本地权限源启用。浏览器不能指定作者资格、审核或发布授权。
export function publicationReader(store, communityOrigin, verify, limit, authority, discussion) {
  if (!validAuthority(authority)) return null;
  const pending = new Map();

  // 同一账号在请求处理中重新换票时，保守地中止本进程中该账号尚未返回的读取。
  // 不保存历史凭据，也不替代签发端的会话校验。
  function invalidate(subject) {
    pending.delete(subject);
  }

  async function read(req, request) {
    const path = req.url;
    const reply = path === "/v1/publication-reply";
    const notifications = path === "/v1/publication-notifications";
    const comments = reply || path === "/v1/publication-discussion";
    requireValue(!(notifications || comments || interactions.has(path)) || discussion === true, 404, "接口不存在");
    requireValue(req.method === "POST", 405, "请求方式不支持");
    const token = apiCredential(req, communityOrigin);
    const subject = req.headers["x-lemo-subject"];
    const revision = req.headers["x-lemo-revision"];
    requireValue(isSubject(subject) && revision === sessionRevision(token), 401, "社区会话已变化");
    const batch = pending.get(subject) ?? { count: 0 };
    pending.set(subject, batch);
    batch.count++;
    async function check() {
      const actor = await verify(false, token, { requirePauseStatus: true, signal: request?.signal });
      requireValue(actor.subject === subject && pending.get(subject) === batch, 401, "社区会话已变化");
      requireValue(actor.paused === false, 403, "暂时不能读取图文");
      return { subject, eligible: true, paused: false, admin: actor.admin };
    }
    try {
      const body = await readJson(req);
      const keys = fields.get(path);
      requireValue(keys && Object.keys(body).length === keys.length &&
        keys.every(key => Object.hasOwn(body, key)));
      const actor = await check();
      limit(subject, path, body.toggle);
      if (notifications) return store.publicationNotifications(actor, body, authority);
      if (interactions.has(path)) return store.publicationInteraction(actor, path, body, authority);
      if (comments) return store.publicationDiscussion(actor, body, authority, reply);
      if (path === "/v1/publication-query") return store.queryPublications(actor, body.query, authority);
      if (path === "/v1/publication-detail") return store.publicationDetail(actor, body.id, authority, discussion);
      return await store.publicationImage(actor, body.id, body.slot, authority, check, request);
    } finally {
      if (--batch.count === 0 && pending.get(subject) === batch) pending.delete(subject);
    }
  }

  return { read, invalidate };
}
