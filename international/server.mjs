import { createServer } from "node:http";
import { apiCredential, loadSite, protect, signIn } from "./http.mjs";
import { checkOrigins, Failure, isSubject, makeBridge, readJson, requireValue } from "./protocol.mjs";
import { communityStore } from "./store.mjs";

const fields = new Map([
  ["/v1/session", []],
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
    const limit = path === "/v1/feed" || path === "/v1/session" ? ++actor.reads <= 120 :
      path === "/v1/moderate" ? ++actor.decisions <= 100 : ++actor.writes <= 20;
    requireValue(limit, 429, "操作过于频繁，请稍后重试");
  };
}

export function createCommunityServer({ database, origin, communityOrigin, issuer, secret, publicDir }) {
  checkOrigins(origin, communityOrigin, issuer);
  const verify = makeBridge(issuer, secret);
  const site = loadSite(publicDir);
  const store = communityStore(database);
  const limit = rateLimiter();

  async function api(req) {
    const path = req.url;
    const expected = fields.get(path);
    requireValue(path === "/v1/feed" || !!expected, 404, "接口不存在");
    requireValue(req.method === (expected ? "POST" : "GET"), 405, "请求方式不支持");
    const token = apiCredential(req, communityOrigin);
    const subject = req.headers["x-lemo-subject"];
    const session = path === "/v1/session";
    if (!session) requireValue(isSubject(subject), 401, "请重新进入国际社区");
    const data = expected && await readJson(req);
    if (expected) {
      requireValue(Object.keys(data).length === expected.length &&
        expected.every(key => Object.hasOwn(data, key)));
    }

    // 仅发送私信时提交接收者的社区号，不发送私信内容、帖子或举报上下文。
    const recipient = path === "/v1/messages" ? data.recipient : undefined;
    if (recipient !== undefined) requireValue(isSubject(recipient));
    const actor = await verify(false, token, { recipient });
    // 多标签页共享 Cookie，旧页面不能将自己的草稿发送到刚登录的新账号。
    if (!session || subject !== undefined) requireValue(subject === actor.subject, 401, "社区账号已切换");
    limit(actor.subject, path);
    if (session) return { subject: actor.subject, admin: actor.admin };
    const publishing = path === "/v1/moderate" && data.action === "publish";
    if (actor.paused && (["/v1/posts", "/v1/comments", "/v1/messages"].includes(path) || publishing)) {
      throw new Failure(403, "社区暂时停止发布，请稍后再试");
    }
    if (publishing) {
      // 先验管理员再查待审记录。作者编号仅取自社区库，不接受前端代填。
      requireValue(actor.admin, 403, "需要社区管理员权限");
      const author = store.pendingAuthor(data);
      const review = await verify(false, token, { author });
      requireValue(review.subject === actor.subject && review.admin && !review.paused,
        403, "审核权限或社区状态已变化");
      return store.write(path, review, data);
    }
    return path === "/v1/feed" ? store.feed(actor) : store.write(path, actor, data);
  }

  const server = createServer({ headersTimeout: 10000, requestTimeout: 15000 }, async (req, res) => {
    protect(res);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    try {
      if (req.url === "/sso") {
        await signIn(req, res, origin, verify, store);
        return;
      }
      const file = req.method === "GET" && site.get(req.url.split("?", 1)[0]);
      if (file) {
        res.setHeader("Content-Type", file.type);
        res.end(file.body);
        return;
      }
      res.end(JSON.stringify(await api(req)));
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
