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

module.exports = { summaries };
