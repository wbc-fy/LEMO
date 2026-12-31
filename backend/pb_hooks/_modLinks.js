// modparts.pb.js 负责注册。请求状态只在调用期间持有。
// 关联变更既要核对目标也要核对来源。删除仍允许作者解除已发布的关联。
function checkPart(e, id, message, publishing) {
  let part;
  try {
    part = e.app.findRecordById("mod_parts", id);
    if (part.getString("authorId") !== e.auth.id) throw Error();
    if (!publishing || part.getString("status") !== "published") return;
  } catch {
    throw new BadRequestError(message);
  }
  require(__hooks + "/_phoneGate.js").check(e.auth);
}

function create(e) {
  if (e.auth && !e.auth.isSuperuser()) {
    checkPart(e, e.record.getString("partId"), "只能给自己的改件挂适配机体", true);
  }
  require(__hooks + "/_siteCatalog.js").part(e);
  require(__hooks + "/_patrol.js").review(e.app, e.record, "mod_part_kits", false);
  e.next();
}

function update(e) {
  if (e.auth && !e.auth.isSuperuser()) {
    const ids = [e.record.getString("partId"), e.record.original().getString("partId")];
    for (const id of ids) checkPart(e, id, "只能迁移自己改件之间的适配机体链接", true);
  }
  require(__hooks + "/_siteCatalog.js").part(e);
  require(__hooks + "/_patrol.js").review(e.app, e.record, "mod_part_kits", true);
  e.next();
}

function remove(e) {
  if (e.auth && !e.auth.isSuperuser()) {
    checkPart(e, e.record.getString("partId"), "只能删除自己改件的适配机体链接", false);
  }
  e.next();
}

module.exports = { create, update, remove };
