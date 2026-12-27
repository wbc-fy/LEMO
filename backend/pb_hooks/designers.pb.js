/// <reference path="../pb_data/types.d.ts" />
/**
 * 设计师索引的服务端聚合（V3.1.6 P2 第五批；二次复审修订）。
 *
 * 背景：原来的 `listDesignersPage` / `listModPartDesigners` 是"最多扫 1000 条已发布作品 →
 * Node 侧分组 → 全量排序 → 切片"，作品破千或设计师破 60 后必然失真。
 *
 * 现在的读取顺序（**全部在一个事务里，读同一份快照**）：
 *   1) 分页查询：GROUP BY authorId + 关键词 join users + 排序 + LIMIT/OFFSET；
 *   2) 总数查询：同一 WHERE 的 COUNT(*) 子查询；
 *   3) 作者资料：一次 OR 查询——**失败必须整体失败**（500），不允许"作者资料挂了也照常 200"；
 *   4) 代表作：一次窗口函数
 *      ROW_NUMBER() OVER (PARTITION BY authorId ORDER BY created DESC, id ASC)
 *      每位作者独立取前 3 件；这一次查询失败**允许降级**为空代表作（缩略图而已）。
 *   5) 代表作的二次读取**重新校验 published 与作者归属**（即使没有事务快照兜底，
 *      查询间隙被下架/改挂的作品也进不来）。
 *
 * 排序一律带唯一 `id` 决胜，保证同名同作品数作者跨页不重不漏。
 *
 * 输入边界（2026-12-07 复审 P2）：
 *   - 关键词超长**截断**到 64 字符而不是报错：搜索框粘贴长文本是常见误操作，
 *     静默收敛比让设计师页整页进错误态更友好，且 >64 的搜索没有实际语义；
 *   - 页码收敛到 1..1000（前端只会给 1..n；上限只挡构造的超大 OFFSET）；
 *   - LIKE 的 `%`/`_`/`\` 一律转义 + `ESCAPE '\'`：用户输入按**字面量**匹配，
 *     不再把 `%` 当通配符（否则 "100%" 会命中整个库）。
 *
 * 口径（与详情页同权限）：只统计 `status='published'`、authorId 非空、且作者仍在 users
 * （INNER JOIN）的作品；已删除作者的作品不进索引，计数与分页一致。
 * 空昵称回落 handle，再回落「设计师」；handle 为空时前端不渲染主页链接。
 *
 * JSVM 注意：原始 SQL 的行扫描必须传"模型数组/模型"给 all()/one()，传空会抛
 * `Invalid variable type: must be a pointer`；无占位符时不要 bind 空对象。
 * 对外只暴露白名单字段，异常只回通用文案（细节仅进服务端日志）。
 */
routerAdd("POST", "/api/lemo/designers/query", (e) => {
  /* 输入边界（本次复审 P2）：常量与转义函数内联在 handler 里，沿用 pb_hooks 自包含约定 */
  const MAX_KEYWORD = 64;
  const MAX_PAGE = 1000;
  const escapeLike = (value) => String(value).replace(/[\\%_]/g, (ch) => "\\" + ch);
  try {
    const body = e.requestInfo().body || {};
    const rawKeyword = String(body.keyword || "").trim();
    /* 超长关键词截断而不是 400：搜索框粘贴长文本属常见误操作，整页报错比收敛更难用 */
    const keyword = rawKeyword.length > MAX_KEYWORD ? rawKeyword.slice(0, MAX_KEYWORD) : rawKeyword;
    const escaped = escapeLike(keyword);
    const kwParam = "%" + escaped + "%";
    const sort = String(body.sort || "recommend");
    const page = Math.min(MAX_PAGE, Math.max(1, parseInt(body.page, 10) || 1));
    const perPage = Math.min(100, Math.max(1, parseInt(body.perPage, 10) || 20));
    const offset = (page - 1) * perPage;

    /* ESCAPE '\\' 让 % / _ / \ 按字面量匹配（否则 "100%" 会命中整个库） */
    const matchesAuthor = (param) =>
      "(u.name LIKE " + param + " ESCAPE '\\' OR u.handle LIKE " + param + " ESCAPE '\\')";
    const kwFilter = keyword ? " AND " + matchesAuthor("{:kw}") : "";
    const base = " FROM mod_parts p JOIN users u ON u.id = p.authorId " +
      "WHERE p.status = 'published' AND p.authorId != ''" + kwFilter + " GROUP BY p.authorId";

    /* 在分页前区分全名、前缀和包含。只调整搜索推荐，同级仍按认证、作品数和稳定顺序排列。 */
    const rankSearch = keyword && sort === "recommend";
    const relevance = rankSearch
      ? "CASE WHEN " + matchesAuthor("{:exact}") + " THEN 0 WHEN " + matchesAuthor("{:prefix}") + " THEN 1 ELSE 2 END, "
      : "";
    const order =
      sort === "latest"
        ? " ORDER BY lastWorkAt DESC, worksCount DESC, name ASC, id ASC"
        : sort === "works"
          ? " ORDER BY worksCount DESC, name ASC, id ASC"
          : " ORDER BY " + relevance + "official DESC, worksCount DESC, name ASC, id ASC";

    /* 故障注入（仅测试用）：author=作者资料故障（应 500）；reps=代表作故障（应降级） */
    const fault = String($os.getenv("LEMO_FAULT_DESIGNERS") || "");

    let pageRows = [];
    let totalItems = 0;
    let userById = {};
    let repsByAuthor = {};

    /* 读快照：分页、总数、作者、代表作在同一次事务里完成 */
    e.app.runInTransaction((tx) => {
      const listQuery = tx.db().newQuery(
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
      if (rankSearch) listQuery.bind({ kw: kwParam, exact: escaped, prefix: escaped + "%" }).all(rows);
      else if (keyword) listQuery.bind({ kw: kwParam }).all(rows);
      else listQuery.all(rows);
      pageRows = rows;

      const countQuery = tx.db().newQuery("SELECT COUNT(*) AS c FROM (SELECT p.authorId" + base + ")");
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

      /* --- 作者资料：不可静默失败 --- */
      if (fault === "author") throw new Error("author query failed");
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

      /* --- 代表作：窗口函数，每位作者独立前 3；失败允许降级 --- */
      try {
        if (fault === "reps") throw new Error("reps query failed");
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

        /* 二次读取**重新限定 published**：窗口查询与这次读取之间可能已被下架 */
        const partFilter = 'status = "published" && (' +
          repIds.map((id) => 'id = "' + id + '"').join(" || ") + ")";
        const partRows = tx.findRecordsByFilter("mod_parts", partFilter, "", repIds.length, 0);
        const byId = {};
        for (let i = 0; i < partRows.length; i++) {
          const r = partRows[i];
          const ex = r.publicExport();
          const actualAuthor = String(ex.authorId || "");
          /* 组装时校验作者归属：查询间隙改挂的作品不能混进旧作者的代表作 */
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
        console.log("[designers] 代表作查询降级（不影响主结果）: " + err);
        repsByAuthor = {};
      }
    });

    /* 作者行缺失（极端情况）→ 该条不进本页，避免展示"无名作者" */
    const designers = [];
    for (let i = 0; i < pageRows.length; i++) {
      const r = pageRows[i];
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
    /* 对外只回通用文案：详情仅进服务端日志 */
    console.log("[designers] query 异常: " + err);
    return e.json(500, { ok: false, error: "设计师索引查询失败" });
  }
});
