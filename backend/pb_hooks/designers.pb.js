/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师索引的服务端聚合（V3.1.6 P2 第五批；复审修订）。
 *
 * 背景：原来的 `listDesignersPage` / `listModPartDesigners` 是"最多扫 1000 条已发布作品 →
 * Node 侧分组 → 全量排序 → 切片"，作品破千或设计师破 60 后必然失真（旧设计师消失、
 * 计数被截断、搜索只在前 60 名里匹配）。
 *
 * 这里改成 SQL 聚合：
 *   1) 分页查询：GROUP BY authorId + 关键词 join users + 排序 + LIMIT/OFFSET；
 *   2) 总数查询：同一 WHERE 的 COUNT(*) 子查询；
 *   3) 作者资料：一次 OR 查询（≤ perPage 个子句）——**失败必须整体失败**（500），
 *      不允许"作者资料挂了也照常 200"；
 *   4) 代表作：一次窗口函数查询
 *      ROW_NUMBER() OVER (PARTITION BY authorId ORDER BY created DESC, id ASC)
 *      每位作者独立取前 3 件（不再"全局 LIMIT 后按作者分组"，分布极不均时也不会
 *      某些作者只剩 0–1 件）；这一次查询失败**允许降级**为空代表作（缩略图而已）。
 *
 * 排序一律带唯一 `id` 决胜，保证同名同作品数作者跨页不重不漏。
 *
 * 口径（与详情页同权限）：只统计 `status='published'` 且 authorId 非空的作品，且
 * 作者必须仍在 users 表中（已删除作者的作品不进索引，计数与分页一致）。
 * 空昵称回落 handle，再回落「设计师」；handle 为空时前端不渲染主页链接（user.handle=''）。
 *
 * JSVM 注意：原始 SQL 的行扫描必须传"模型数组/模型"给 all()/one()，传空会抛
 * `Invalid variable type: must be a pointer`；无占位符时不要 bind 空对象。
 *
 * 入参 { keyword?, sort?, page?, perPage? }；返回
 *   { designers: [{id, worksCount, lastWorkAt, name, official, user, works}], totalItems, totalPages, page, perPage }
 * 对外只暴露白名单字段，异常只回通用文案（细节仅进服务端日志）。
 */
routerAdd("POST", "/api/lemo/designers/query", (e) => {
  try {
    const body = e.requestInfo().body || {};
    const keyword = String(body.keyword || "").trim();
    const sort = String(body.sort || "recommend");
    const page = Math.max(1, parseInt(body.page, 10) || 1);
    const perPage = Math.min(100, Math.max(1, parseInt(body.perPage, 10) || 20));
    const offset = (page - 1) * perPage;

    /* 只认已存在作者（INNER JOIN）；关键词匹配昵称 / 乐模号 */
    const kwFilter = keyword ? " AND (u.name LIKE {:kw} OR u.handle LIKE {:kw})" : "";
    const base = " FROM mod_parts p JOIN users u ON u.id = p.authorId " +
      "WHERE p.status = 'published' AND p.authorId != ''" + kwFilter + " GROUP BY p.authorId";

    /* 三种排序都补 id 决胜：同名同作品数的作者不会跨页重复/漏掉 */
    const order =
      sort === "latest"
        ? " ORDER BY lastWorkAt DESC, worksCount DESC, name ASC, id ASC"
        : sort === "works"
          ? " ORDER BY worksCount DESC, name ASC, id ASC"
          : " ORDER BY official DESC, worksCount DESC, name ASC, id ASC";

    const listQuery = e.app.db().newQuery(
      "SELECT p.authorId AS id, COUNT(*) AS worksCount, MAX(p.created) AS lastWorkAt," +
      " COALESCE(NULLIF(u.name, ''), NULLIF(u.handle, ''), '设计师') AS name," +
      " COALESCE(u.official, 0) AS official" +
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

    /* --- 作者资料：不可静默失败 --- */
    const userById = {};
    if (ids.length) {
      const userFilter = ids.map((id) => 'id = "' + id + '"').join(" || ");
      const userRows = e.app.findRecordsByFilter("users", userFilter, "", Math.max(perPage, 20), 0);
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
    }

    /* --- 代表作：窗口函数，每位作者独立前 3 件；失败允许降级 --- */
    const repsByAuthor = {};
    if (ids.length) {
      try {
        const inList = ids.map((id) => '"' + id + '"').join(",");
        const repRows = arrayOf(new DynamicModel({ id: "", authorId: "" }));
        e.app.db().newQuery(
          "SELECT id, authorId FROM (" +
          " SELECT id, authorId, ROW_NUMBER() OVER (PARTITION BY authorId ORDER BY created DESC, id ASC) AS rn" +
          " FROM mod_parts WHERE status = 'published' AND authorId IN (" + inList + ")" +
          ") WHERE rn <= 3 ORDER BY authorId ASC, rn ASC"
        ).all(repRows);

        const repIds = [];
        const orderByAuthor = {};
        for (let i = 0; i < repRows.length; i++) {
          const rid = String(repRows[i].id || "");
          const author = String(repRows[i].authorId || "");
          if (!rid || !author) continue;
          repIds.push(rid);
          const arr = orderByAuthor[author] || (orderByAuthor[author] = []);
          arr.push(rid);
        }
        if (repIds.length) {
          const partFilter = repIds.map((id) => 'id = "' + id + '"').join(" || ");
          const partRows = e.app.findRecordsByFilter("mod_parts", partFilter, "", repIds.length, 0);
          const byId = {};
          for (let i = 0; i < partRows.length; i++) {
            const r = partRows[i];
            const ex = r.publicExport();
            byId[String(r.id)] = {
              id: String(r.id),
              authorId: String(ex.authorId || ""),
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
              if (rec) list.push(rec);
            }
            repsByAuthor[author] = list;
          }
        }
      } catch (err) {
        console.log("[designers] 代表作查询降级（不影响主结果）: " + err);
        for (const key in repsByAuthor) delete repsByAuthor[key];
      }
    }

    /* 作者行缺失（查询间隙被删）→ 该条不进本页，避免展示"无名作者" */
    const designers = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const id = String(r.id || "");
      if (!id || !userById[id]) continue;
      designers.push({
        id,
        worksCount: Number(r.worksCount || 0),
        lastWorkAt: String(r.lastWorkAt || ""),
        name: String(r.name || ""),
        official: Boolean(r.official),
        user: userById[id],
        works: repsByAuthor[id] || [],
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
    /* 对外只回通用文案：详情仅进服务端日志（P3-6） */
    console.log("[designers] query 异常: " + err);
    return e.json(500, { ok: false, error: "设计师索引查询失败" });
  }
});

/* 结构注释：该 GROUP BY 走 (status, authorId, created) 覆盖索引，
   索引在迁移 1798300000_designer_index 中创建；代表作窗口函数复用同一索引。 */
