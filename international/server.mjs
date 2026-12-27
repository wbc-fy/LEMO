import { createServer } from "node:http";
import { Failure, isSubject, makeBridge, readJson, requireValue, serviceOrigin } from "./protocol.mjs";
import { communityStore } from "./store.mjs";

const fields = new Map([
  ["/v1/exchange", ["code"]],
  ["/v1/posts", ["title", "body"]],
  ["/v1/comments", ["postId", "body"]],
  ["/v1/messages", ["recipient", "body"]],
  ["/v1/block", ["subject", "blocked"]],
  ["/v1/report", ["kind", "target", "body"]],
  ["/v1/moderate", ["kind", "target", "action"]],
  ["/v1/remove", ["kind", "target"]],
]);

// 单进程每分钟最多 20 次内容写入，读操作和治理分别限额。边缘代理另按 IP 限流。
function rateLimiter() {
  const actors = new Map();
  let window = 0;
  return (subject, path) => {
    const next = Math.floor(Date.now() / 60000);
    if (window !== next) {
      window = next;
      actors.clear();
    }
    const actor = actors.get(subject) ?? { reads: 0, writes: 0, decisions: 0 };
    actors.set(subject, actor);
    const limit = path === "/v1/feed" ? ++actor.reads <= 120 :
      path === "/v1/moderate" ? ++actor.decisions <= 100 : ++actor.writes <= 20;
    requireValue(limit, 429, "操作过于频繁，请稍后重试");
  };
}

export function createCommunityServer({ database, origin, issuer, secret }) {
  const web = serviceOrigin(origin);
  const verify = makeBridge(issuer, secret);
  const store = communityStore(database);
  const limit = rateLimiter();

  async function route(req, res) {
    requireValue(req.headers.origin === web, 403, "来源站点不可用");
    res.setHeader("Access-Control-Allow-Origin", web);
    const path = req.url;
    const expected = fields.get(path);
    requireValue(path === "/v1/feed" || !!expected, 404, "接口不存在");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", expected ? "POST" : "GET");
      return { ok: true };
    }
    requireValue(req.method === (expected ? "POST" : "GET"), 405, "请求方式不支持");
    const data = expected && await readJson(req);
    if (expected) {
      requireValue(Object.keys(data).length === expected.length &&
        expected.every(key => Object.hasOwn(data, key)));
    }

    if (path === "/v1/exchange") {
      const session = await verify(true, data.code);
      store.register(session.subject);
      return session;
    }
    const bearer = /^Bearer ([a-zA-Z0-9]{48})$/.exec(req.headers.authorization ?? "");
    // 仅发送私信时提交接收者的社区号，不发送私信内容、帖子或举报上下文。
    const recipient = path === "/v1/messages" ? data.recipient : undefined;
    if (recipient !== undefined) requireValue(isSubject(recipient));
    const actor = await verify(false, bearer?.[1], { recipient });
    limit(actor.subject, path);
    const publishing = path === "/v1/moderate" && data.action === "publish";
    if (actor.paused && (["/v1/posts", "/v1/comments", "/v1/messages"].includes(path) || publishing)) {
      throw new Failure(403, "社区暂时停止发布，请稍后再试");
    }
    if (publishing) {
      // 先验管理员再查待审记录。作者编号仅取自社区库，不接受前端代填。
      requireValue(actor.admin, 403, "需要社区管理员权限");
      const author = store.pendingAuthor(data);
      const review = await verify(false, bearer[1], { author });
      requireValue(review.subject === actor.subject && review.admin && !review.paused,
        403, "审核权限或社区状态已变化");
      return store.write(path, review, data);
    }
    return path === "/v1/feed" ? store.feed(actor) : store.write(path, actor, data);
  }

  const server = createServer({ headersTimeout: 10000, requestTimeout: 15000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      res.end(JSON.stringify(await route(req, res)));
    } catch (error) {
      // 不记录请求体、凭证、上下文和数据库异常原文。
      if (!req.complete) res.setHeader("Connection", "close");
      res.statusCode = error instanceof Failure ? error.status : 500;
      res.end(JSON.stringify({ message: error instanceof Failure ? error.message : "社区暂时不可用" }));
    }
  });
  server.once("close", store.close);
  return server;
}
