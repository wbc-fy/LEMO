/// <reference path="../pb_data/types.d.ts" />
// 只返回公开笔记的统计和真实行号，正文和图片仍走原集合读规则与映射。
// 公开获赞包含广告。代表作另排除广告和文字封面，同赞按最新优先。
routerAdd("GET", "/api/lemo/author-posts", (e) => {
  const query = e.requestInfo().query || {};
  const author = String(query.author || "");
  if (!author || author.length > 128) return e.json(400, { error: "作者编号无效" });
  if (query.kind === "likes") {
    const page = Number(query.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 1000000)
      return e.json(400, { error: "页码无效" });
    // 先过滤下架及已删除的笔记再分页，避免总数包含私密内容或翻出空页。
    const rows = arrayOf(new DynamicModel({ id: "", total: 0 }));
    e.app.db().newQuery(`
      WITH visible AS (
        SELECT MIN(p.id) AS id, i.created, i.id AS interaction
        FROM user_interactions i JOIN posts p ON p.legacyId = i.postId
        WHERE i.ownerId = {:author} AND i.kind = 'like'
          AND p.status = 'published' AND i.postId != ''
        GROUP BY i.id, i.created
      ), batch AS (
        SELECT * FROM visible ORDER BY created DESC, interaction ASC LIMIT 24 OFFSET {:offset}
      )
      SELECT COALESCE(batch.id, '') AS id, counts.total
      FROM (SELECT COUNT(*) AS total FROM visible) counts LEFT JOIN batch ON 1
      ORDER BY batch.created DESC, batch.interaction ASC
    `).bind({ author, offset: (page - 1) * 24 }).all(rows);
    return e.json(200, {
      total: rows.length ? rows[0].total : 0,
      ids: Array.from(rows, (r) => r.id).filter(Boolean),
    });
  }
  const rows = arrayOf(new DynamicModel({ total: 0, likes: 0, highlight: "" }));
  e.app.db().newQuery(`
    SELECT COUNT(*) AS total, COALESCE(SUM(likes), 0) AS likes,
      COALESCE((
        SELECT id FROM posts
        WHERE authorId = {:author} AND status = 'published' AND isAd = 0
          AND (CASE WHEN json_valid(covers) THEN
            COALESCE(json_extract(covers, '$[0].noteArt'), '') = ''
            ELSE 1 END)
          AND photo NOT IN ('', '[]', 'null')
        ORDER BY likes DESC, created DESC, id ASC LIMIT 1
      ), '') AS highlight
    FROM posts WHERE authorId = {:author} AND status = 'published'
  `).bind({ author }).all(rows);
  return e.json(200, { total: rows[0].total, likes: rows[0].likes, highlight: rows[0].highlight });
});
