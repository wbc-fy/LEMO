/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师索引的服务端聚合（V3.1.6 P2 第五批）。
 *
 * 背景：原来的 `listDesignersPage` / `listModPartDesigners` 是"最多扫 1000 条已发布作品 →
 * Node 侧分组 → 全量排序 → 切片"，作品破千或设计师破 60 后必然失真（旧设计师消失、
 * 计数被截断、搜索只在前 60 名里匹配）。
 *
 * 这里改成一条 SQL GROUP BY：
 *   SELECT authorId, COUNT(*), MAX(created) ... GROUP BY authorId
 * 关键词直接 join users 在服务端匹配，排序/分页/总数都在 SQL 里完成；
 * 每页再各用**一次** OR 查询补代表作与作者资料（≤ perPage 个作者），不做 N+1。
 *
 * 口径（与详情页同权限）：只统计 `status='published'` 且 authorId 非空的作品；
 * 草稿/下架/删除/改作者后自然从聚合里消失——不需要额外清理。
 *
 * JSVM 注意：原始 SQL 的行扫描必须传"模型数组/模型"给 all()/one()，
 * 传空（无参）会抛 `Invalid variable type: must be a pointer`。
 *
 * 入参 { keyword?, sort?, page?, perPage? }，返回
 *   { designers: [{id, worksCount, lastWorkAt, name, official, user, works:[行...]}], totalItems, totalPages, page, perPage }
 * 行都是 publicExport() 结果，由前端 mapPartRow 统一映射。匿名可读（只查 published）。
 */
routerAdd("POST", "/api/lemo/designers/query", (e) => {
  try {
    const body = e.requestInfo().body || {};
    const keyword = String(body.keyword || "").trim();
    const sort = String(body.sort || "recommend");
    const page = Math.max(1, parseInt(body.page, 10) || 1);
    const perPage = Math.min(100, Math.max(1, parseInt(body.perPage, 10) || 20));
    const offset = (page - 1) * perPage;

    /* 关键词：昵称 / 乐模号 */
    const kwFilter = keyword ? " AND (u.name LIKE {:kw} OR u.handle LIKE {:kw})" : "";
    const base = " FROM mod_parts p LEFT JOIN users u ON u.id = p.authorId " +
      "WHERE p.status = 'published' AND p.authorId != ''" + kwFilter + " GROUP BY p.authorId";

    /* 排序语义与前端 sortDesigners 一致：
       推荐 = 官方优先 → 作品数降序 → 昵称；最新 = 最近作品时间降序 → 作品数 → 昵称；作品数 = 作品数降序 → 昵称 */
    const order =
      sort === "latest"
        ? " ORDER BY lastWorkAt DESC, worksCount DESC, name ASC"
        : sort === "works"
          ? " ORDER BY worksCount DESC, name ASC"
          : " ORDER BY official DESC, worksCount DESC, name ASC";

    const listQuery = e.app.db().newQuery(
      "SELECT p.authorId AS id, COUNT(*) AS worksCount, MAX(p.created) AS lastWorkAt," +
      " COALESCE(NULLIF(u.name, ''), u.handle, '') AS name, COALESCE(u.official, 0) AS official" +
      base + order + " LIMIT " + perPage + " OFFSET " + offset
    );
    const rows = arrayOf(new DynamicModel({
      id: "",
      worksCount: 0,
      lastWorkAt: "",
      name: "",
      official: false,
    }));
    if (keyword) listQuery.bind({ kw: "%" + keyword + "%" }).all(rows);
    else listQuery.all(rows);

    const countQuery = e.app.db().newQuery("SELECT COUNT(*) AS c FROM (SELECT p.authorId" + base + ")");
    const totalModel = new DynamicModel({ c: 0 });
    if (keyword) countQuery.bind({ kw: "%" + keyword + "%" }).one(totalModel);
    else countQuery.one(totalModel);
    const totalItems = Number(totalModel.c || 0);

    const ids = [];
    for (let i = 0; i < rows.length; i++) {
      const id = String(rows[i].id || "");
      if (id) ids.push(id);
    }
    const worksByAuthor = {};
    const userById = {};

    if (ids.length) {
      /* 每页一次 OR（≤ perPage 个子句，长度可控），按作者分组取前 3 件代表作 */
      const idFilter = ids.map((id) => 'authorId = "' + id + '"').join(" || ");
      let workRows = [];
      try {
        workRows = e.app.findRecordsByFilter(
          "mod_parts",
          'status = "published" && (' + idFilter + ")",
          "-created",
          Math.max(perPage * 4, 40),
          0
        );
      } catch (err) {
        workRows = [];
      }
      for (let i = 0; i < workRows.length; i++) {
        const row = workRows[i];
        const author = row.getString("authorId");
        const bucket = worksByAuthor[author] || (worksByAuthor[author] = []);
        if (bucket.length < 3) bucket.push(row.publicExport());
      }

      const userFilter = ids.map((id) => 'id = "' + id + '"').join(" || ");
      let userRows = [];
      try {
        userRows = e.app.findRecordsByFilter("users", userFilter, "", Math.max(perPage, 20), 0);
      } catch (err) {
        userRows = [];
      }
      for (let i = 0; i < userRows.length; i++) {
        const u = userRows[i];
        userById[String(u.id)] = u.publicExport();
      }
    }

    const designers = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const id = String(r.id || "");
      designers.push({
        id,
        worksCount: Number(r.worksCount || 0),
        lastWorkAt: String(r.lastWorkAt || ""),
        name: String(r.name || ""),
        official: Boolean(r.official),
        user: userById[id] || null,
        works: worksByAuthor[id] || [],
      });
    }

    return e.json(200, {
      ok: true,
      designers,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
      page,
      perPage,
    });
  } catch (err) {
    console.log("[designers] query 异常: " + err);
    return e.json(500, { ok: false, error: "设计师索引查询失败", detail: String(err) });
  }
});

/* 结构注释：SQLite 上该 GROUP BY 走 (status, authorId, created) 覆盖索引，
   对应索引在迁移 1798300000_designer_index 中创建。 */
