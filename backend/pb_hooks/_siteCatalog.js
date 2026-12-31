// 只处理原站双库中明确带来源的型号。未带前缀的 ID 保持原有共享目录语义。
const visible = "siteCatalog=true && siteRetired=false";
function check(app, ref) {
  if (!/^kit:[a-z0-9]{15}$/.test(ref) ||
      !app.findRecordsByFilter("kits",visible+" && id={:id}","",1,0,{id:ref.slice(4)}).length)
    throw new BadRequestError("本站型号暂不可关联");
}
function tags(record) {
  const raw = record.getString("tags");
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list.filter(t => typeof t === "string" && t.startsWith("乐模 型号/kit:")) : [];
}
function post(e, editing) {
  const links = tags(e.record);
  if (!links.length) return;
  if (links.length !== 1 || e.record.getString("kitId")) throw new BadRequestError("只能关联一个型号");
  // 下架不能阻止撤稿或普通编辑。新关联和重新投稿须重新确认可见性。
  if (editing && tags(e.record.original())[0] === links[0] &&
      (e.record.getString("status") === e.record.original().getString("status") ||
       ["draft","removed"].includes(e.record.getString("status")))) return;
  check(e.app, links[0].slice("乐模 型号/".length));
}
function part(e) {
  const id = e.record.getString("kitId");
  if (!id.includes(":")) return;
  if ($os.getenv("LEMO_SHARED_ACCOUNT") !== "1" || $os.getenv("LEMO_EDITION") !== "legacy")
    throw new BadRequestError("型号编号无效");
  check(e.app,id);
}

// 只通过国际站本地管理员身份进入已有 PB 记录接口，其他路径继续按分区拒绝。
function admin(e) {
  const method = e.request.method;
  const id = e.request.url.path.split("/")[5];
  if (!e.auth || !e.auth.getBool("isAdmin") || e.request.url.query().get("expand")) throw new ForbiddenError();
  if (method === "GET") return;
  const body = e.requestInfo().body;
  if ("id" in body || Object.keys(body).some(k => k.startsWith("siteCatalog") && k !== "siteCatalog"))
    throw new ForbiddenError();
  if (method === "POST" && !id && body.siteCatalog === true) return;
  if (method === "PATCH" && id && (body.siteCatalog === undefined || body.siteCatalog === true) &&
      e.app.findRecordById("kits",id).getBool("siteCatalog")) return;
  throw new ForbiddenError();
}
module.exports = { visible,check,post,part,admin };
