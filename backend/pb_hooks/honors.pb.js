/// <reference path="../pb_data/types.d.ts" />
// 授权记录不开放集合 API。公开接口只投影有效头衔与已复核的公开作品。
routerAdd("GET", "/api/lemo/designer-honors", e => {
  const query = e.requestInfo().query || {};
  const owner = String(query.owner || "");
  const active = "g.ended='' AND u.isBanned=0";
  if (owner) {
    const rows = arrayOf(new DynamicModel({code:""}));
    e.app.db().newQuery("SELECT g.code FROM designer_grants g JOIN users u ON u.id=g.owner WHERE "+active+
      " AND g.owner={:owner} AND g.code!='work'").bind({owner}).all(rows);
    return e.json(200, {codes:rows.map(r => r.code)});
  }

  const q = String(query.q || "").trim().slice(0,60);
  const offset = Math.max(0, Math.min(10000,parseInt(query.page,10)||1)-1)*18;
  const designers = arrayOf(new DynamicModel({id:"",name:"",handle:"",avatar:"",codes:""}));
  const works = arrayOf(new DynamicModel({id:"",owner:"",rev:0}));
  const match = "instr(lower(u.name||' '||u.handle),lower({:q}))>0";
  const order = " ORDER BY g.created DESC,g.id DESC LIMIT 19 OFFSET {:offset}";
  e.app.db().newQuery("SELECT u.id,u.name,u.handle,u.avatar,"+
    "(SELECT group_concat(h.code) FROM designer_grants h WHERE h.owner=u.id AND h.ended='' AND h.code!='work') AS codes "+
    "FROM designer_grants g JOIN users u ON u.id=g.owner WHERE "+active+" AND g.code='certified' AND "+match+order)
    .bind({q,offset}).all(designers);
  e.app.db().newQuery("SELECT p.id,g.owner,p.rev FROM designer_grants g JOIN users u ON u.id=g.owner "+
    "JOIN mod_parts p ON p.id=g.part AND p.authorId=u.id AND p.status='published' AND p.rev=g.revision "+
    "JOIN designer_grants c ON c.owner=u.id AND c.code='certified' AND c.ended='' "+
    "WHERE "+active+" AND g.code='work' AND ("+match+" OR instr(lower(p.title),lower({:q}))>0)"+order)
    .bind({q,offset}).all(works);
  return e.json(200, {designers:designers.slice(0,18),works:works.slice(0,18),more:designers.length>18 || works.length>18});
});

routerAdd("GET", "/api/lemo/admin/honors", e => {
  const query = e.requestInfo().query || {};
  const primary = e.auth.getBool("isAdmin") && !e.auth.getBool("isBanned") && e.auth.id === $os.getenv("ADMIN_USER_ID");
  if (!query.owner) return e.json(200,{primary});
  if (!primary) throw new ForbiddenError("仅主管理员可管理荣誉");
  const owner = String(query.owner);
  const codes = e.app.findRecordsByFilter("designer_grants","owner={:owner} && ended='' && code!='work'","",10,0,{owner}).map(r=>r.getString("code"));
  const works = arrayOf(new DynamicModel({id:"",title:"",rev:0,updated:"",approved:0}));
  if (codes.includes("certified")) {
    const offset = Math.max(0,(parseInt(query.page,10)||1)-1)*10;
    e.app.db().newQuery("SELECT p.id,p.title,p.rev,p.updated,g.id IS NOT NULL AS approved FROM mod_parts p "+
      "LEFT JOIN designer_grants g ON g.part=p.id AND g.owner=p.authorId AND g.code='work' AND g.ended='' "+
      "WHERE p.authorId={:owner} AND p.status='published' AND instr(lower(p.title),lower({:q}))>0 "+
      "ORDER BY p.created DESC,p.id DESC LIMIT 11 OFFSET {:offset}")
      .bind({owner,offset,q:String(query.q||"").trim().slice(0,60)}).all(works);
  }
  return e.json(200,{codes,works:works.slice(0,10),more:works.length>10});
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/lemo/admin/honors", e => {
  const body = e.requestInfo().body;
  e.app.runInTransaction(tx => {
    const me = tx.findRecordById("users",e.auth.id);
    if (!me.getBool("isAdmin") || me.getBool("isBanned") || me.id !== $os.getenv("ADMIN_USER_ID"))
      throw new ForbiddenError("仅主管理员可管理荣誉");
    const {code,owner,on} = body;
    const part = code === "work" ? body.part : "";
    if (!["certified","original","engineering","painting","mentor","community","work"].includes(code) ||
        typeof on !== "boolean" || typeof owner !== "string" || (code==="work" && (!part || typeof part!=="string")))
      throw new BadRequestError("无效的荣誉操作");
    const user = tx.findRecordById("users",owner);
    if (!on) {
      const scope = code==="certified" ? "code IN ('certified','work')" : "code={:code} AND part={:part}";
      tx.db().newQuery("UPDATE designer_grants SET ended={:time},endedBy={:issuer} WHERE owner={:owner} AND ended='' AND "+scope)
        .bind({owner,code,part,time:new Date().toISOString(),issuer:me.id}).execute();
      return;
    }
    if (user.getBool("isBanned")) throw new BadRequestError("账号已封禁");
    const active = (kind,id) => tx.findRecordsByFilter("designer_grants",
      "owner={:owner} && code={:kind} && part={:id} && ended=''","",1,0,{owner,kind,id}).length>0;
    if (part) {
      if (!active("certified","")) throw new BadRequestError("请先认证设计师");
      const work = tx.findRecordById("mod_parts",part);
      if (work.getString("authorId")!==owner || work.getString("status")!=="published" ||
          work.getInt("rev")!==body.rev || work.getString("updated")!==body.updated)
        throw new BadRequestError("作品已变更，请重新审核");
    }
    if (active(code,part)) return;
    const grant = new Record(tx.findCollectionByNameOrId("designer_grants"));
    grant.set("owner",owner);
    grant.set("issuer",me.id);
    grant.set("code",code);
    grant.set("part",part);
    if (part) grant.set("revision",body.rev);
    tx.save(grant);
  });
  return e.json(200,{ok:true});
}, $apis.requireAuth("users"));
