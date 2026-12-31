// 跨站展品留言仍使用 comments.ownedRecord。只有原站确认公开、未关闭并同意共享的
// 真实目标才可关联。只保留公开编号和本地归属，不搬运标题、图片、日志或原站账号编号。
function active() {
  return typeof $os !== "undefined" && $os.getenv("LEMO_EDITION") === "legacy" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1";
}
function valid(id) {
  return typeof id === "string" && /^[a-z0-9]{15}$/.test(id);
}

// 由国内 check 在服务密钥、请求源、站点和请求形状均通过后调用。
function prove(e, settings, id) {
  try {
    if (!valid(id)) throw Error();
    const model = e.app.findRecordById("owned_models",id);
    const owner = e.app.findRecordById("users",model.getString("ownerId"));
    if (model.getString("ownerId") !== owner.id || !model.getBool("isPublic") || model.getString("reviewKey") ||
        model.getBool("commentsClosed") || require(__hooks + "/_youth.js").blocked(e.app, owner.id) ||
        !e.app.canAccessRecord(model, e.requestInfo(), model.collection().viewRule) ||
        require(__hooks + "/_international.js").eligibility(owner)) throw Error();
    const row = new DynamicModel({subject:""});
    e.app.db().newQuery("SELECT subject FROM lemo_community_consent WHERE owner={:owner} AND revoked=0 AND revision={:revision}")
      .bind({owner:owner.id,revision:settings.revision}).one(row);
    return {target:id,subject:row.subject,paused:require(__hooks + "/_patrol.js").config(e.app).mode === "stop"};
  } catch { throw new ForbiddenError("展品不可留言"); }
}

function resolve(app,id) {
  try {
    if (!active() || !valid(id)) throw Error();
    return require(__hooks + "/_sharedAccount.js").ownedOwner(app,id);
  } catch { throw new BadRequestError("展品不可见或已关闭留言"); }
}

function verify(link,id,owner) {
  if (!link || link.id !== id || link.getString("ownerId") !== owner ||
      link.getString("legacyId") !== "shared_owned_" + id || link.getString("reviewKey") ||
      link.getBool("commentsClosed") || !link.getBool("isPublic")) throw new ForbiddenError("展品关联已失效");
}

// 仅作为同库关系目标；工具端 owned_models 的读取始终由 partition 拒绝在完整站提供。
function withOwned(e,id) {
  const app = e.app;
  const owner = resolve(app,id);
  try {
    app.runInTransaction(tx => {
      const rows = tx.findRecordsByFilter("owned_models","id={:id}","",1,0,{id});
      if (rows.length) verify(rows[0],id,owner);
      else {
        const link = new Record(tx.findCollectionByNameOrId("owned_models"));
        link.set("id",id);
        link.set("legacyId","shared_owned_" + id);
        link.set("ownerId",owner);
        link.set("modelName","共享展品");
        link.set("isPublic",true);
        tx.save(link);
        verify(link,id,owner);
      }
      e.app = tx;
      e.next();
    });
  } finally { e.app = app; }
}

// 读、编辑、审核均按原始目标再核验；本地关联的 isPublic 不能单独作为许可。
function check(app,comment,seen) {
  if (!active()) return;
  if (comment.getString("targetType") === "kit" && comment.getString("postId").startsWith("kit:")) {
    const ref = comment.getString("postId");
    if ("kit:" + comment.getString("kitRecord") !== ref) throw new ForbiddenError();
    if (!seen?.has(ref)) require(__hooks + "/_siteCatalog.js").check(app,ref);
    seen?.add(ref);
    return;
  }
  if (comment.getString("targetType") !== "owned") return;
  const id = comment.getString("ownedRecord");
  if (!valid(id) || id !== comment.getString("postId")) throw new ForbiddenError();
  if (seen?.has(id)) return;
  const link = app.findRecordById("owned_models",id);
  verify(link,id,resolve(app,id));
  seen?.add(id);
}

function guard(e) {
  if (!active()) return e.next();
  const seen = new Set();
  const reactions = e.collection.name === "comment_reactions";
  for (const record of e.records || [e.record]) {
    const comment = reactions ? e.app.findRecordById("comments",record.getString("commentRecord")) : record;
    if (comment.getString("targetType") === "kit" && comment.getString("postId").startsWith("kit:") &&
        !e.requestEvent.auth) throw new ForbiddenError();
    check(e.app,comment,seen);
  }
  e.next();
}

module.exports = { prove, withOwned, check, guard };
