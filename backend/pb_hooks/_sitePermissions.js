// 先由 PB 解析真实集合，避免 records 和 files 改用内部集合编号后越界。
const toolCollections = new Set([
  "kits", "kit_prices", "kit_quote_reviews", "kit_requests", "kit_tag_audits", "kit_tag_proposals",
  "kit_tag_definitions", "kit_tag_decisions",
  "build_models", "build_sessions", "cabinet_stages", "collection_sets", "owned_albums",
  "owned_model_parts", "owned_models", "virtual_collectibles",
]);
function partition(e, tools) {
  const path = e.request.url.path;
  const method = e.request.method;
  const read = method === "GET" || method === "HEAD";
  if (path === "/api/health" || path === "/api/lemo/international/identity" || path === "/api/lemo/sms/status") return;
  if (path === "/api/lemo/self-flags" && read) return;
  if (path === "/api/lemo/youth") {
    const body = e.requestInfo().body;
    if (tools && method === "POST" && body.accountId === e.auth.id &&
        ["status","minute","discover"].includes(body.action)) return;
    throw new ForbiddenError();
  }
  if (path === "/api/files/token") {
    if (!tools || method !== "POST") throw new ForbiddenError();
    return;
  }
  const collection = /^\/api\/(collections|files)\/([^/]+)\//.exec(path);
  if (collection) {
    let name;
    try { name = e.app.findCollectionByNameOrId(collection[2]).name; }
    catch { throw new ForbiddenError(); }
    if (!tools && collection[1] === "collections" && e.request.url.query().get("expand"))
      throw new ForbiddenError();
    if (tools && (name === "kits" || name === "kit_quote_reviews") && (e.request.url.query().get("siteCatalog") || e.request.url.query().get("siteDirectory"))) throw new ForbiddenError();
    if (name === "users") {
      if (tools && !read) {
        // 只允许编辑委托票本人公开资料。继续经过原 users 规则、敏感词、文件审核与配额。
        const allowed = ["name","bio","gender","region","avatarStyle","avatar","cover"];
        if (!e.auth || method !== "PATCH" || path !== "/api/collections/users/records/" + e.auth.id ||
            Object.keys(e.requestInfo().body).some(key => !allowed.includes(key))) throw new ForbiddenError();
      }
      return name;
    }
    if (name === "cabinet_journals" || name === "cabinet_objects" || toolCollections.has(name) !== tools) throw new ForbiddenError();
    return name;
  }
  const toolPath = path.startsWith("/api/lemo/cabinet/") || path.startsWith("/api/lemo/patrol/album/") ||
    ["/api/lemo/kit-dealers","/api/lemo/kit-market","/api/lemo/kit-tags","/api/lemo/kit-image-holds"].includes(path);
  if (tools !== toolPath) throw new ForbiddenError();
}

// 在原 PB 请求链内继续校验投稿、审核、配额与归属，管理员不绕过业务检查。
function guardModPart(e) {
  if (!e.auth?.isSuperuser() && !e.auth?.getBool("isAdmin")) throw new ForbiddenError("工具站未开放该操作");
  e.next();
}

function guardLink(e, editing) {
  const ref = e.record.getString("siteRef");
  const part = e.record.getString("modPartId");
  const tools = require(__hooks + "/_edition.js").toolsOnly();
  if (editing && e.record.original().getString("siteRef")) throw new ForbiddenError("请解除原关联后重选");
  const delegated = e.requestEvent.get("lemoDelegated") === true;
  if (ref) {
    if (!tools || !delegated || editing || part || e.record.getString("note") ||
        !/^(kit|part):[a-z0-9]{15}$/.test(ref)) throw new ForbiddenError("无效的目录关联");
  } else if (tools && part) {
    if (delegated || e.app.findRecordById("mod_parts", part).getString("status") !== "published")
      throw new ForbiddenError("该改件暂不可关联");
  }
}

module.exports = { partition, guardModPart, guardLink };
