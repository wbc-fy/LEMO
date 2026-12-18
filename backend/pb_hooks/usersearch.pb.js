/// <reference path="../pb_data/types.d.ts" />
/**
 * 全局搜索「用户」分组的服务端聚合（2026-12-18 搜索页设计师→用户）。
 *
 * 背景：原来的「设计师」分组只从 `mod_parts` 已发布作品反推作者，
 * 认证设计师没有已发布作品时在搜索里完全不可见（认证关系在 designer_grants，
 * 不在作品表）。改成用户搜索后，任何 users 行都能按昵称/乐模号搜到；
 * 是否认证由 designer_grants 的 codes 带回，前端在名片旁显示徽章。
 *
 * 读取顺序（同一事务、同一快照）：
 *   1) 分页查询：users LEFT JOIN published mod_parts，按用户聚合作品数/最近作品；
 *      认证位由 designer_grants(code='certified', ended='') 现查；
 *   2) 总数查询：同一 WHERE 的 COUNT(*)（不含作品 join，避免重复计数）；
 *   3) 用户资料：一次 OR 查询（失败必须整体失败 → 500）；
 *   4) 代表作：窗口函数每位用户前 3 件，失败允许降级为空（缩略图而已）。
 *
 * 口径：
 *   - 被封禁（isBanned）的账号不进搜索；
 *   - 只统计 `status='published'` 的作品；草稿/下架不影响用户本身出现；
 *   - 空昵称回落 handle，再回落「用户」；handle 为空时前端不渲染主页链接；
 *   - codes 是设计师荣誉（certified/original/...，不含 work），前端只消费认证位。
 *
 * 输入边界与 designers.pb.js 一致：关键词 >64 字符截断；页码 1..1000；
 * perPage 1..100；LIKE 的 `%`/`_`/`\` 转义并加 ESCAPE。
 *
 * JSVM 注意：原始 SQL 行扫描必须传 DynamicModel 数组给 all()/one()；
 * handler 自包含（顶层常量/函数在 handler 内会 ReferenceError，LESSONS §八.8）。
 */
routerAdd("POST", "/api/lemo/users/query", (e) => {
  const MAX_KEYWORD = 64;
  const MAX_PAGE = 1000;
  const escapeLike = (value) => String(value).replace(/[\\%_]/g, (ch) => "\\" + ch);
  try {
    const body = e.requestInfo().body || {};
    const rawKeyword = String(body.keyword || "").trim();
    const keyword = rawKeyword.length > MAX_KEYWORD ? rawKeyword.slice(0, MAX_KEYWORD) : rawKeyword;
    const kwParam = keyword ? "%" + escapeLike(keyword) + "%" : "";
    const sort = String(body.sort || "recommend");
    const page = Math.min(MAX_PAGE, Math.max(1, parseInt(body.page, 10) || 1));
    const perPage = Math.min(100, Math.max(1, parseInt(body.perPage, 10) || 20));
    const offset = (page - 1) * perPage;

    /* 只搜可用账号；关键词按昵称/乐模号字面量匹配 */
    const kwFilter = keyword
      ? " AND (u.name LIKE {:kw} ESCAPE '\\' OR u.handle LIKE {:kw} ESCAPE '\\')"
      : "";
    const base = " FROM users u WHERE COALESCE(u.isBanned, 0) = 0" + kwFilter;

    /* 认证位用子查询现查：relation 列 owner 在 SQL 里就是 users.id 文本 */
    const certifiedExpr =
      " CASE WHEN EXISTS (SELECT 1 FROM designer_grants h" +
      " WHERE h.owner = u.id AND h.code = 'certified' AND h.ended = '') THEN 1 ELSE 0 END AS certified";
    const codesExpr =
      " COALESCE((SELECT group_concat(h2.code) FROM designer_grants h2" +
      " WHERE h2.owner = u.id AND h2.ended = '' AND h2.code != 'work'), '') AS codes";

    const order =
      sort === "latest"
        ? " ORDER BY created DESC, worksCount DESC, name ASC, id ASC"
        : sort === "works"
          ? " ORDER BY worksCount DESC, name ASC, id ASC"
          : " ORDER BY certified DESC, official DESC, worksCount DESC, name ASC, id ASC";

    let pageRows = [];
    let totalItems = 0;
    let userById = {};
    let repsByAuthor = {};

    e.app.runInTransaction((tx) => {
      const listQuery = tx.db().newQuery(
        "SELECT u.id AS id, COUNT(p.id) AS worksCount," +
        " COALESCE(MAX(p.created), '') AS lastWorkAt," +
        " COALESCE(NULLIF(u.name, ''), NULLIF(u.handle, ''), '用户') AS name," +
        " COALESCE(u.official, 0) AS official," +
        " COALESCE(u.created, '') AS created," +
        certifiedExpr + "," + codesExpr +
        " FROM users u LEFT JOIN mod_parts p" +
        " ON p.authorId = u.id AND p.status = 'published'" +
        " WHERE COALESCE(u.isBanned, 0) = 0" + kwFilter +
        " GROUP BY u.id" + order +
        " LIMIT " + perPage + " OFFSET " + offset
      );
      const rows = arrayOf(new DynamicModel({
        id: "",
        worksCount: 0,
        lastWorkAt: "",
        name: "",
        official: false,
        created: "",
        certified: 0,
        codes: "",
      }));
      if (keyword) listQuery.bind({ kw: kwParam }).all(rows);
      else listQuery.all(rows);
      pageRows = rows;

      /* 总数不含作品 join：用户数与作品数无关，避免 LEFT JOIN 干扰 */
      const countQuery = tx.db().newQuery("SELECT COUNT(*) AS c" + base);
      const totalModel = new DynamicModel({ c: 0 });
      if (keyword) countQuery.bind({ kw: kwParam }).one(totalModel);
      else countQuery.one(totalModel);
      totalItems = Number(totalModel.c || 0);

      const ids = [];
      for (let i = 0; i < rows.length; i++) {
        const id = String(rows[i].id || "");
        if (id) ids.push(id);
      }
      if (!ids.length) return;

      /* --- 用户资料：不可静默失败 --- */
      const userFilter = ids.map((id) => 'id = "' + id + '"').join(" || ");
      const userRows = tx.findRecordsByFilter("users", userFilter, "", Math.max(perPage, 20), 0);
      for (let i = 0; i < userRows.length; i++) {
        const u = userRows[i];
        const ex = u.publicExport();
        userById[String(u.id)] = {
          id: String(u.id),
          collectionId: String(ex.collectionId || ""),
          collectionName: String(ex.collectionName || ""),
          handle: String(ex.handle || ""),
          name: String(ex.name || ""),
          bio: String(ex.bio || ""),
          avatar: String(ex.avatar || ""),
          avatarStyle: ex.avatarStyle || null,
          official: Boolean(ex.official),
        };
      }

      /* --- 代表作：窗口函数，每位用户独立前 3（与 designers.pb.js 同口径） --- */
      try {
        const inList = ids.map((id) => '"' + id + '"').join(",");
        const repRows = arrayOf(new DynamicModel({ id: "", authorId: "" }));
        tx.db().newQuery(
          "SELECT id, authorId FROM (" +
          " SELECT id, authorId, ROW_NUMBER() OVER (PARTITION BY authorId ORDER BY created DESC, id ASC) AS rn" +
          " FROM mod_parts WHERE status = 'published' AND authorId IN (" + inList + ")" +
          ") WHERE rn <= 3 ORDER BY authorId ASC, rn ASC"
        ).all(repRows);

        const repIds = [];
        const orderByAuthor = {};
        const expectedAuthor = {};
        for (let i = 0; i < repRows.length; i++) {
          const rid = String(repRows[i].id || "");
          const author = String(repRows[i].authorId || "");
          if (!rid || !author) continue;
          repIds.push(rid);
          expectedAuthor[rid] = author;
          const arr = orderByAuthor[author] || (orderByAuthor[author] = []);
          arr.push(rid);
        }
        if (!repIds.length) return;

        const partFilter = 'status = "published" && (' +
          repIds.map((id) => 'id = "' + id + '"').join(" || ") + ")";
        const partRows = tx.findRecordsByFilter("mod_parts", partFilter, "", repIds.length, 0);
        const byId = {};
        for (let i = 0; i < partRows.length; i++) {
          const r = partRows[i];
          const ex = r.publicExport();
          const actualAuthor = String(ex.authorId || "");
          if (expectedAuthor[String(r.id)] !== actualAuthor) continue;
          if (String(ex.status || "") !== "published") continue;
          byId[String(r.id)] = {
            id: String(r.id),
            authorId: actualAuthor,
            collectionId: String(ex.collectionId || ""),
            collectionName: String(ex.collectionName || ""),
            title: String(ex.title || ""),
            intro: String(ex.intro || ""),
            category: String(ex.category || ""),
            license: String(ex.license || ""),
            status: String(ex.status || ""),
            glbKey: String(ex.glbKey || ""),
            processedKey: String(ex.processedKey || ""),
            pieceCount: Number(ex.pieceCount || 0),
            fitText: String(ex.fitText || ""),
            fitScopes: ex.fitScopes || [],
            coverFocus: ex.coverFocus || null,
            effectPhotos: ex.effectPhotos || [],
            created: String(ex.created || ""),
            likeCount: Number(ex.likeCount || 0),
          };
        }
        for (const author in orderByAuthor) {
          const list = [];
          for (let i = 0; i < orderByAuthor[author].length; i++) {
            const rec = byId[orderByAuthor[author][i]];
            if (!rec || rec.authorId !== author) continue;
            list.push(rec);
          }
          repsByAuthor[author] = list;
        }
      } catch (err) {
        console.log("[users] 代表作查询降级（不影响主结果）: " + err);
        repsByAuthor = {};
      }
    });

    /* 用户行缺失（极端情况）→ 该条不进本页 */
    const users = [];
    for (let i = 0; i < pageRows.length; i++) {
      const r = pageRows[i];
      const id = String(r.id || "");
      if (!id || !userById[id]) continue;
      const codes = String(r.codes || "");
      users.push({
        id,
        worksCount: Number(r.worksCount || 0),
        lastWorkAt: String(r.lastWorkAt || ""),
        name: String(r.name || ""),
        official: Boolean(r.official),
        certified: Boolean(Number(r.certified || 0)),
        codes: codes ? codes.split(",") : [],
        user: userById[id],
        works: repsByAuthor[id] || [],
      });
    }

    return e.json(200, {
      ok: true,
      users,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
      page,
      perPage,
    });
  } catch (err) {
    console.log("[users] query 异常: " + err);
    return e.json(500, { ok: false, error: "用户搜索失败" });
  }
});
