// 调用方先筛选可见用户。只返回搜索和作者列表共用的公开字段。
function summaries(tx, ids, perPage) {
  const userById = {};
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
  return userById;
}

// 两个列表沿用同一事务、排序与下架复核。只有设计师列表返回模型和适配字段。
function representatives(tx, ids, detailed) {
  const repsByAuthor = {};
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
  if (!repIds.length) return repsByAuthor;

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
      ...(detailed ? {
        glbKey: String(ex.glbKey || ""),
        processedKey: String(ex.processedKey || ""),
        pieceCount: Number(ex.pieceCount || 0),
        fitText: String(ex.fitText || ""),
        fitScopes: ex.fitScopes || [],
      } : {}),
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
  return repsByAuthor;
}

module.exports = { summaries, representatives };
