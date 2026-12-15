/// <reference path="../pb_data/types.d.ts" />

// 无论请求者权限，公开查询始终在同一条 SQL 中复核父行；拒绝模糊匹配和客户端提供的证据。
routerAdd("POST", "/api/lemo/part-fits/query", (e) => {
  const body = e.requestInfo().body || {};
  const keys = ["partId", "kitId"].filter((key) => key in body);
  const key = keys[0];
  const id = body[key];
  const page = body.page === undefined ? 1 : body.page;
  if (keys.length !== 1 || typeof id !== "string" || !/^[a-zA-Z0-9]{15}$/.test(id) ||
      !Number.isSafeInteger(page) || page < 1 || page > 10000) {
    return e.json(400, { message: "请选择一个有效的机体或改件" });
  }
  const rows = arrayOf(new DynamicModel({
    partId: "", title: "", author: "", handle: "", kitId: "", name: "",
    claim: "", evidence: "", conditions: "", updated: "", partUpdated: "", kitUpdated: "",
    testedStatus: "", testedEvidence: "", verifiedBy: "", verifiedOn: "",
  }));
  e.app.db().newQuery(
    "SELECT p.id AS partId, p.title, u.name AS author, u.handle, k.id AS kitId, k.name, " +
    "l.claim, l.evidence, l.conditions, l.updated, p.updated AS partUpdated, k.updated AS kitUpdated, " +
    "l.testedStatus, l.testedEvidence, l.verifiedBy, l.verifiedOn " +
    "FROM mod_part_kits l JOIN mod_parts p ON l.partId=p.id JOIN kits k ON k.id=l.kitId " +
    "JOIN users u ON u.id=p.authorId WHERE p.status='published' AND l." + key + "={:id} " +
    "ORDER BY l.partId,l.kitId LIMIT 51 OFFSET {:offset}"
  ).bind({ id, offset: (page - 1) * 50 }).all(rows);

  const items = [];
  for (let i = 0; i < rows.length && i < 50; i++) {
    const r = rows[i];
    const conditions = r.conditions.trim();
    const evidence = r.evidence.trim();
    const claim = ["confirmed", "incompatible", "conditional"].includes(r.claim) && evidence &&
      (r.claim !== "conditional" || conditions) ? r.claim : "unverified";
    const date = new Date(r.verifiedOn);
    const current = r.updated && r.updated >= r.partUpdated && r.updated >= r.kitUpdated;
    // 条件未满足、实测早于版本变更、作品与实测冲突时，不能肯定适配。
    const tested = current && r.testedEvidence.trim() && r.verifiedBy.trim() &&
      Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === r.verifiedOn &&
      r.verifiedOn <= new Date().toISOString().slice(0, 10) &&
      r.verifiedOn >= r.partUpdated.slice(0, 10) && r.verifiedOn >= r.kitUpdated.slice(0, 10) &&
      (r.testedStatus === "incompatible" || (r.testedStatus === "conditional" && conditions) ||
        (r.testedStatus === "confirmed" && !conditions && claim !== "incompatible"));
    // 作者自报肯定适配仍只作为线索。条件与反证必须附出处。
    const status = tested ? r.testedStatus : claim === "confirmed" ? "unverified" : claim;
    items.push({
      partId: r.partId, title: r.title, author: r.author || r.handle || "设计师", handle: r.handle,
      kitId: r.kitId, name: r.name, status, conditions, claim, evidence,
      test: tested ? { by: r.verifiedBy, date: r.verifiedOn, evidence: r.testedEvidence } : null,
    });
  }
  return e.json(200, { items, hasMore: rows.length > 50 });
});
