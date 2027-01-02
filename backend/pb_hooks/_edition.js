// 部署级限制。空配置和明确的 legacy 兼容旧站，拼错的非空值不能放开发言。
function domestic() {
  const value = $os.getenv("LEMO_EDITION");
  return !!value && value !== "legacy";
}

// 精确匹配用于启用跨站能力。domestic 仍对未知的非空发行值施加写入限制。
// 不在模块加载时缓存环境，注册钩子和请求处理器共用同一判断。
function isCn() {
  return $os.getenv("LEMO_EDITION") === "cn";
}

function sharingEnabled() {
  return $os.getenv("LEMO_SHARED_ACCOUNT") === "1";
}

function toolsOnly() {
  return isCn() && sharingEnabled();
}

function pairedSite() {
  return sharingEnabled() && $os.getenv("LEMO_EDITION") === "legacy";
}

function guardMessages() {
  if (domestic()) throw new ForbiddenError("国内版未开放用户私信");
}

function guardPublish(kind, record) {
  if (!domestic()) return;
  if (kind === "comments") throw new ForbiddenError("国内版评论与留言只供浏览");
  if (kind === "posts" && toolsOnly()) throw new ForbiddenError("工具站未开放笔记投稿");
  if (kind === "posts" && record.getString("board") !== "广场")
    throw new ForbiddenError("国内版仅支持广场作品投稿");
}

function guardWrite(e, editing) {
  if (!domestic()) return;
  const kind = e.collection.name;
  if (kind === "private_messages") return guardMessages();
  const record = e.record;
  if (kind === "posts") {
    const old = editing && record.original();
    if (toolsOnly() && !e.auth?.isSuperuser() && !e.auth?.getBool("isAdmin"))
      throw new ForbiddenError("工具站未开放笔记投稿");
    const status = record.getString("status");
    // 私有草稿可继续保存，旧论坛草稿改投广场仍须走版权及审核检查。
    if (status === "draft" && (!old || old.getString("status") === "draft")) return;
    if (old) {
      // 只允许管理员退回或下架；作者伪造 status 会被后续钩子回滚，不能据此放行。
      if (["removed", "draft"].includes(status) && (e.auth?.isSuperuser() || e.auth?.getBool("isAdmin")))
        return;
      if (old.getString("status") !== "draft") guardPublish(kind, old);
    }
  }
  guardPublish(kind, record);
}

// 工具站不读取旧社区正文，保留管理员治理和用户主动撤销。
function guardCommunityRead(e) {
  if (!e.auth?.isSuperuser() && !e.auth?.getBool("isAdmin")) throw new ForbiddenError("工具站未开放社区浏览");
  e.next();
}

module.exports = { isCn, sharingEnabled, pairedSite, guardCommunityRead, toolsOnly, domestic, guardMessages, guardPublish, guardWrite };
