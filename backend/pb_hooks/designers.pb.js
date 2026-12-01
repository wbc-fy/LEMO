/// <reference path="../pb_data/types.d.ts" />
// 索引与改件目录使用相同的公开状态。数据库分组、排序、分页，避免从最近作品抽样。
routerAdd("GET", "/api/lemo/designers", (e) => {
  const query = e.requestInfo().query || {};
  const page = Math.max(1, Math.min(100000, Math.floor(Number(query.page) || 1)));
  const size = Math.max(1, Math.min(16, Math.floor(Number(query.perPage) || 12)));
  const orders = {
    recommended: "u.official DESC, workCount DESC, latest DESC, u.id",
    recent: "latest DESC, u.id",
    works: "workCount DESC, latest DESC, u.id",
  };
  const sort = query.sort === "recent" || query.sort === "works" ? query.sort : "recommended";
  const term = String(query.q || "").trim().slice(0, 80);
  const match = "%" + term.replace(/[\\%_]/g, "\\$&") + "%";
  const from = `FROM users u
    JOIN (SELECT authorId, COUNT(*) AS workCount, MAX(created) AS latest
      FROM mod_parts WHERE status='published' GROUP BY authorId) p ON p.authorId=u.id
    WHERE u.handle!='' AND ({:term}='' OR u.name LIKE {:match} ESCAPE '\\'
      OR u.handle LIKE {:match} ESCAPE '\\' OR u.bio LIKE {:match} ESCAPE '\\')`;
  const rows = arrayOf(new DynamicModel({ id: "", handle: "", name: "", bio: "", workCount: 0, official: 0 }));
  const total = new DynamicModel({ count: 0 });
  e.app.db().newQuery("SELECT COUNT(*) AS count " + from).bind({ term, match }).one(total);
  e.app.db().newQuery(`SELECT u.id,u.handle,u.name,u.bio,u.official,p.workCount ${from}
    ORDER BY ${orders[sort]} LIMIT {:size} OFFSET {:offset}`)
    .bind({ term, match, size, offset: (page - 1) * size }).all(rows);
  return e.json(200, { items: rows, page, totalItems: total.count, totalPages: Math.ceil(total.count / size) });
});
