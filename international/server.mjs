import { publicationPaths, publicationReader, sessionRevision } from "./publication-read.mjs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { apiCredential, protect, setCommunityCookie, signIn } from "./http.mjs";
import { discussionTarget } from "./comments.mjs";
import { checkOrigins, Failure, isSubject, makeBridge, readJson, requireValue } from "./protocol.mjs";
import { communityStore } from "./store.mjs";
import { readPublication } from "./publication-files.mjs";

const fields = new Map([
  ["/v1/session", []],
  ["/v1/web", []],
  ["/v1/signout", []],
  ["/v1/posts", ["title", "body"]],
  ["/v1/comments", ["postId", "body"]],
  ["/v1/messages", ["recipient", "body"]],
  ["/v1/mail", ["peer", "before"]],
  ["/v1/mail/read", ["peer"]],
  ["/v1/mail/hide", ["id"]],
  ["/v1/discussion", ["kind", "target", "page", "perPage"]],
  ["/v1/reply", ["kind", "target", "body", "parent", "replyTo"]],
  ["/v1/reactions", ["kind", "target", "emoji"]],
  ["/v1/engagement", ["target"]],
  ["/v1/block", ["subject", "blocked"]],
  ["/v1/report", ["kind", "target", "body"]],
  ["/v1/moderate", ["kind", "target", "action"]],
  ["/v1/remove", ["kind", "target"]],
]);
const reads = new Set(["/v1/publication-favorites", "/v1/publication-notifications", "/v1/publication-query", "/v1/publication-detail", "/v1/publication-image",
  "/v1/publication-discussion", "/v1/publication-engagement", "/v1/feed", "/v1/session", "/v1/web", "/v1/signout", "/v1/mail",
  "/v1/mail/read", "/v1/blocks", "/v1/reports", "/v1/discussion", "/v1/engagement"]);
const optional = new Map([["/v1/messages", ["clientToken"]], ["/v1/engagement", ["kind", "comment"]]]);

// 单进程每分钟最多 20 次内容写入，读操作和治理分别限额。边缘代理另按 IP 限流。
function rateLimiter() {
  const actors = new Map();
  let window = 0;
  return (subject, path, toggle) => {
    const next = Math.floor(Date.now() / 60000);
    if (window !== next) {
      window = next;
      actors.clear();
    }
    const actor = actors.get(subject) ?? { reads: 0, writes: 0, decisions: 0 };
    actors.set(subject, actor);
    const reading = reads.has(path) || (toggle === false &&
      (path === "/v1/publication-like" || path === "/v1/publication-favorite"));
    const limit = reading ? ++actor.reads <= 120 :
      path === "/v1/moderate" ? ++actor.decisions <= 100 : ++actor.writes <= 20;
    requireValue(limit, 429, "操作过于频繁，请稍后重试");
  };
}

// 从收到请求头开始计时。图文表单要读完才能区分带图提交和私有预览。
function publicationRequest(req, res) {
  if (req.url !== "/v1/publications" && req.url !== "/v1/publication-image") return;
  const controller = new AbortController();
  const start = performance.now();
  const cancel = () => controller.abort();
  let end, timer;
  function limit(ms) {
    clearTimeout(timer);
    end = start + ms;
    timer = setTimeout(() => {
      cancel();
      if (!req.complete) req.destroy();
    }, Math.max(0, end - performance.now()));
    timer.unref();
  }
  function ensure() {
    if (res.destroyed || req.socket.destroyed || performance.now() >= end) cancel();
    requireValue(!controller.signal.aborted, 408, "请求中断或超时");
  }
  res.once("close", cancel);
  limit(req.url === "/v1/publications" ? 120000 : 15000);
  return {
    signal: controller.signal, ensure,
    short() { limit(15000); ensure(); },
    close() { clearTimeout(timer); res.off("close", cancel); },
  };
}

export function createCommunityServer({ database, origin, communityOrigin, issuer, secret, publicationAuthority, publicationDiscussion, publicationRemote }) {
  checkOrigins(origin, communityOrigin, issuer);
  const verify = makeBridge(issuer, secret);
  const store = communityStore(database, { publicationRemote });
  const limit = rateLimiter();
  // 单实例内，未读完表单的请求还没有稿号。只为活跃请求保留随后撤回的稿号摘要，
  // 最多覆盖 120 秒内三个自然分钟的写入额度。对象开始传输后另有库内凭据保护。
  const uploads = new Set();
  const digest = id => createHash("sha256").update(id).digest("hex");
  const reader = publicationReader(store, communityOrigin, verify, limit, publicationAuthority, publicationDiscussion);

  async function exchange(codeMode, code) {
    const next = await verify(codeMode, code);
    reader?.invalidate(next.subject);
    return next;
  }

  async function checkParents(token, actor, discussion) {
    const valid = [];
    let after = "";
    while (true) {
      const oldParents = store.oldParents(actor, discussion, after);
      if (!oldParents.length) break;
      const checked = await verify(false, token, { discussion: { ...discussion, oldParents } });
      requireValue(checked.subject === actor.subject, 401, "社区账号已切换");
      actor = checked;
      valid.push(...actor.discussion.validParents);
      if (oldParents.length < 200) break;
      after = oldParents.at(-1);
    }
    actor.discussion.validParents = valid;
    return actor;
  }

  async function api(req, res, request) {
    const path = req.url;
    if (reader && publicationPaths.includes(path)) return reader.read(req, request);
    if (path === "/v1/publications") {
      requireValue(req.method === "POST", 405, "请求方式不支持");
      const token = apiCredential(req, communityOrigin);
      const subject = req.headers["x-lemo-subject"];
      requireValue(isSubject(subject), 401, "请重新进入国际社区");
      const recheck = () => verify(false, token, { signal: request.signal });
      const upload = { subject, withdrawn: new Set() };
      uploads.add(upload);
      try {
        const actor = await recheck();
        requireValue(actor.subject === subject, 401, "社区账号已切换");
        limit(subject, path);
        return await readPublication(req, async input => {
          // 文件传输期间可能发生撤权或退出。写事务前再次核验，桥接不携带图文。
          if (!input.files.length) request.short();
          const checked = await recheck();
          requireValue(checked.subject === subject, 401, "社区账号已切换");
          const { action, id } = input.metadata;
          if ((action === "submit" || action === "draft") && typeof id === "string") {
            requireValue(upload.withdrawn && !upload.withdrawn.has(digest(id)), 409, "稿件已撤回，请刷新");
          }
          const result = store.publication(checked, input, recheck, request);
          // 删除为同步事务。成功返回后立即标记，不能在事务和标记间让出执行权。
          if (action === "delete" || action === "dropDraft") {
            const key = digest(id);
            for (const earlier of uploads) {
              if (earlier.subject !== subject || !earlier.withdrawn) continue;
              if (earlier.withdrawn.size >= 64) earlier.withdrawn = null;
              else earlier.withdrawn.add(key);
            }
          }
          return result;
        });
      } finally { uploads.delete(upload); }
    }
    const expected = fields.get(path);
    requireValue(["/v1/feed", "/v1/blocks", "/v1/reports"].includes(path) || !!expected, 404, "接口不存在");
    requireValue(req.method === (expected ? "POST" : "GET"), 405, "请求方式不支持");
    const token = apiCredential(req, communityOrigin);
    const subject = req.headers["x-lemo-subject"];
    const session = path === "/v1/session";
    if (!session) requireValue(isSubject(subject), 401, "请重新进入国际社区");
    const data = expected && await readJson(req);
    if (expected) {
      requireValue(Object.keys(data).every(key => expected.includes(key) || optional.get(path)?.includes(key)) &&
        expected.every(key => Object.hasOwn(data, key)));
    }

    // 核验收件人或公开对象标识，正文、表情及举报内容留在国际站。
    const recipient = path === "/v1/messages" ? data.recipient : undefined;
    if (recipient !== undefined) requireValue(isSubject(recipient));
    const named = path === "/v1/discussion" || path === "/v1/reply" ||
      (path === "/v1/engagement" && !Object.hasOwn(data, "comment"));
    const discussion = named ? discussionTarget(data) : undefined;
    let actor = await verify(false, token, { recipient, discussion });
    // 多标签页共享 Cookie，旧页面不能将自己的草稿发送到刚登录的新账号。
    if (!session || subject !== undefined) requireValue(subject === actor.subject, 401, "社区账号已切换");
    limit(actor.subject, path);
    // 同一账号重新进入也会轮换会话，以不可用作凭据的版本号提醒其他标签换票。
    if (session) return { subject: actor.subject, admin: actor.admin,
      revision: sessionRevision(token), ...(reader ? { publicationRead: true } : {}),
      ...(reader && publicationDiscussion === true ? {
        publicationDiscussion: true, publicationInteractions: true, publicationNotifications: true, publicationLikes: true,
        publicationFavorites: true, publicationReports: true,
      } : {}) };
    if (path === "/v1/web" || path === "/v1/signout") {
      // 先确认当前页面和 Cookie 是同一人，避免旧标签页退出新账号或领取其网页授权码。
      const web = path === "/v1/web";
      const checked = await verify(false, token, web ? { web: true } : { signout: true });
      requireValue(checked.subject === subject, 401, "社区账号已切换");
      if (!web) {
        reader?.invalidate(subject);
        setCommunityCookie(res);
      }
      return web ? { webCode: checked.webCode } : { ok: true };
    }
    if (path === "/v1/feed") return store.feed(actor);
    if (path === "/v1/blocks") return store.blocks(subject);
    if (path === "/v1/reports") return store.reports(subject);
    if (path === "/v1/mail") return store.mail(subject, data);
    if (named && path !== "/v1/reply") actor = await checkParents(token, actor, discussion);
    if (path === "/v1/discussion") return store.discuss(actor, data);
    const publishing = path === "/v1/moderate" && data.action === "publish";
    const posting = publishing || ["/v1/posts", "/v1/comments", "/v1/messages", "/v1/reply", "/v1/reactions"].includes(path);
    if (actor.paused && posting) {
      throw new Failure(403, "社区暂时停止发布，请稍后再试");
    }
    const context = store.context(path, actor, data);
    if (context) {
      actor = await verify(false, token, context);
      requireValue(actor.subject === subject && (!publishing || actor.admin) && !(actor.paused && posting),
        403, "审核权限或社区状态已变化");
    }
    if (path === "/v1/engagement") return store.engagement(actor, data);
    return store.write(path, actor, data);
  }

  const server = createServer({ headersTimeout: 10000, requestTimeout: 120000 }, async (req, res) => {
    // Node 的 requestTimeout 整个服务共用。普通请求仍只给 15 秒接收正文。
    if (!req.complete && (req.url !== "/v1/publications" || req.method !== "POST")) {
      const deadline = setTimeout(() => { if (!req.complete) req.destroy(); }, 15000);
      deadline.unref();
      req.once("close", () => clearTimeout(deadline));
    }
    const request = publicationRequest(req, res);
    protect(res);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    try {
      if (req.url === "/sso") {
        await signIn(req, res, origin, exchange, store);
        return;
      }
      res.end(JSON.stringify(await api(req, res, request)));
    } catch (error) {
      // 不记录请求体、凭证、上下文和数据库异常原文。
      if (!req.complete) res.setHeader("Connection", "close");
      res.statusCode = error instanceof Failure ? error.status : 500;
      res.end(JSON.stringify({ message: error instanceof Failure ? error.message : "社区暂时不可用" }));
    } finally { request?.close(); }
  });
  server.once("listening", store.startMediaCleanup);
  server.once("close", store.close);
  return server;
}
