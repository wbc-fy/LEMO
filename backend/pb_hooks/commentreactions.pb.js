/// <reference path="../pb_data/types.d.ts" />
/**
 * 评论互动（2026-11-30 评审修复）
 *
 * 一、写入口校验（onRecordCreateRequest × comment_reactions，全仓唯一占用）：
 *   迁移的 createRule 只保证 "ownerId = 当前登录用户"，**不校验业务语义**：
 *   commentId 是否真实存在、是否属于提交的 postId、emoji 是否在白名单内。
 *   不拦的话：匿名/任意客户端可伪造一条挂在别的帖子下的互动（聚合错位），
 *   或把任意文本当表情存进去，前端会原样渲染成公开气泡。
 *   → 本钩子在 Request 链拒绝：不存在/不匹配/非白名单 throw BadRequestError，
 *     合法请求 e.next() 续链。规则见 docs/LESSONS §八（Request 链拒绝分支可不 next）。
 *
 * 二、读聚合口 GET /api/lemo/comment-engagement?postId=...：
 *   前端 getCommentEngagement 原用 listRows（每页 200 封顶）会漏掉第 201 条起的
 *   计数与「我点过」状态。本路由在服务端分页遍历（500/页，上限 20 页）后只回
 *   聚合结果，详情页响应体积与评论数成正比而不是与互动行数成正比。
 *   返回：{ ok, counts: { commentId: { likes, reactions } }, mine: { commentId:
 *   { liked, reactions:[emoji] } } }；mine 仅登录用户有。
 *
 * JSVM API 依据 types.d.ts：onRecordCreateRequest L1331 / routerAdd L67 /
 *   e.requestInfo().query / e.auth / e.json / findFirstRecordByFilter L6801 /
 *   findRecordsByFilter L6786 / BadRequestError L1096 / record.getString。
 * 铁律：handler 自包含内联；写钩子必须 e.next() 续链；改本文件需重启 serve。
 */

onRecordCreateRequest((e) => {
  require(__hooks + "/_phoneGate.js").check(e.auth);
  require(__hooks + "/_patrol.js").guard(e.app, "reaction");
  /* 白名单必须写在 handler 内联：pb_hooks 的顶层变量在 handler 里不可见（铁律：自包含） */
  const allowedEmojis = ["", "❤️", "😂", "👍", "😮", "😢"];
  // JSVM 不加载网页包。契约测试逐项核对共享清单，旧站与完整站共用原互动表。
  if (!require(__hooks + "/_edition.js").domestic()) allowedEmojis.push(
    "[小乐·太帅了]", "[小乐·好耶]", "[小乐·收到]", "[小乐·谢谢啦]",
    "[小乐·来啦]", "[小乐·学会了]", "[小乐·拿捏了]", "[小乐·求教程]",
    "[小乐·蹲更新]", "[小乐·再买一盒]", "[小乐·让我想想]", "[小乐·零件呢]",
    "[小乐·断桩了]", "[小乐·气鼓鼓]", "[小乐·不想打磨]", "[小乐·明天拼]",
  );
  const rec = e.record;
  const emoji = rec.getString("emoji");
  if (allowedEmojis.indexOf(emoji) === -1) {
    throw new BadRequestError("不支持的表情");
  }
  const postId = rec.getString("postId");
  const commentId = rec.getString("commentId");
  if (!postId || !commentId) {
    throw new BadRequestError("缺少帖子或评论信息");
  }
  let comment = null;
  try {
    comment = e.app.findFirstRecordByFilter("comments", "legacyId = {:c}", { c: commentId });
  } catch (err) {
    comment = null; // 查询无行也会抛：按不存在处理
  }
  if (!comment) throw new BadRequestError("评论不存在或已删除");
  if (typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1")
    require(__hooks + "/_sharedOwned.js").check(e.app,comment);
  if (comment.getString("postId") !== postId) {
    throw new BadRequestError("评论不属于该帖子");
  }
  if (!e.auth || !e.app.canAccessRecord(comment, e.requestInfo(), comment.collection().viewRule)) {
    throw new BadRequestError("评论不存在或不可见");
  }
  rec.set("ownerId", e.auth.isSuperuser() ? rec.getString("ownerId") : e.auth.id);
  rec.set("commentRecord", comment.id);
  e.next();
}, "comment_reactions");

routerAdd("GET", "/api/lemo/comment-engagement", (e) => {
  try {
    const query = e.requestInfo().query || {};
    const postId = String(query.postId || "");
    /* 可选 commentId：写入成功后只回这一条评论的权威计数（前端做单条校正） */
    const onlyCommentId = String(query.commentId || "");
    if (!postId) return e.json(400, { ok: false, error: "缺少 postId" });
    if (typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy") {
      if (postId.startsWith("kit:")) {
        if (!e.auth) throw new ForbiddenError();
        require(__hooks + "/_siteCatalog.js").check(e.app,postId);
      }
      const rows = e.app.findRecordsByFilter("comments","targetType='owned' && postId={:id}","",1,0,{id:postId});
      if (rows.length) require(__hooks + "/_sharedOwned.js").check(e.app,rows[0]);
    }

    let me = "";
    let moderator = 0;
    try {
      const auth = e.auth;
      if (auth && auth.collection().name === "users") {
        me = auth.id;
        moderator = auth.getBool("isAdmin") ? 1 : 0;
      } else if (auth && auth.isSuperuser()) {
        moderator = 1;
      }
    } catch (err) {
      me = ""; // 游客/其他集合 token：只拿公开计数
    }

    /* 计数与本人状态都交给数据库聚合（GROUP BY），不再逐页拉原始行：
       - counts：按 (commentId, emoji) 分组计数，行数 = 不同表情组合数，远小于互动行数；
       - mine：同一过滤下再按 ownerId 收窄，UNIQUE(ownerId,commentId,emoji) 保证每人每键至多一行。
       两条查询都命中 idx_comment_reactions_postId / unique 索引，10 万条量级也是常数次往返。
       JSVM 里 SQL 结果用 arrayOf(new DynamicModel({...})) 接收（dbx.Row / NullStringMap 在此版本不可用）。 */
    const visible = " AND EXISTS (SELECT 1 FROM comments c" +
      " LEFT JOIN posts p ON p.id = c.postRecord LEFT JOIN mod_parts m ON m.id = c.partRecord LEFT JOIN kits k ON k.id = c.kitRecord" +
      " WHERE c.id = comment_reactions.commentRecord AND c.postId = comment_reactions.postId" +
      " AND (((c.targetType = '' OR c.targetType = 'post') AND p.id IS NOT NULL" +
      " AND (p.status = 'published' OR ({:me} != '' AND p.authorId = {:me}) OR {:moderator} = 1))" +
      " OR (c.targetType = 'owned' AND EXISTS (SELECT 1 FROM owned_models o WHERE o.id = c.ownedRecord AND o.isPublic=1 AND o.reviewKey=''))" +
      " OR (c.targetType = 'kit' AND k.id IS NOT NULL)" +
      " OR (c.targetType = 'mod_part' AND m.id IS NOT NULL" +
      " AND (m.status = 'published' OR ({:me} != '' AND m.authorId = {:me}) OR {:moderator} = 1))))";
    const whereExtra = visible + (onlyCommentId ? " AND commentId = {:c}" : "");
    const params = { p: postId, me, moderator };
    if (onlyCommentId) params.c = onlyCommentId;

    const counts = {};
    const agg = arrayOf(new DynamicModel({ commentId: "", emoji: "", n: 0 }));
    e.app
      .db()
      .newQuery(
        "SELECT commentId AS commentId, emoji AS emoji, COUNT(*) AS n FROM comment_reactions" +
          " WHERE postId = {:p}" +
          whereExtra +
          " GROUP BY commentId, emoji"
      )
      .bind(params)
      .all(agg);
    for (let i = 0; i < agg.length; i++) {
      const row = agg[i];
      const commentId = String(row.commentId || "");
      if (!commentId) continue;
      const emoji = String(row.emoji || "");
      const n = Number(row.n) || 0;
      let cell = counts[commentId];
      if (!cell) {
        cell = { likes: 0, reactions: {} };
        counts[commentId] = cell;
      }
      if (emoji) cell.reactions[emoji] = (cell.reactions[emoji] || 0) + n;
      else cell.likes = (cell.likes || 0) + n;
    }

    const mine = {};
    if (me) {
      const mineParams = { ...params, o: me };
      const myRows = arrayOf(new DynamicModel({ commentId: "", emoji: "" }));
      e.app
        .db()
        .newQuery(
          "SELECT commentId AS commentId, emoji AS emoji FROM comment_reactions" +
            " WHERE postId = {:p} AND ownerId = {:o}" +
            whereExtra +
            " GROUP BY commentId, emoji"
        )
        .bind(mineParams)
        .all(myRows);
      for (let i = 0; i < myRows.length; i++) {
        const row = myRows[i];
        const commentId = String(row.commentId || "");
        if (!commentId) continue;
        const emoji = String(row.emoji || "");
        let m = mine[commentId];
        if (!m) {
          m = { liked: false, reactions: [] };
          mine[commentId] = m;
        }
        if (!emoji) m.liked = true;
        else if (m.reactions.indexOf(emoji) === -1) m.reactions.push(emoji);
      }
    }
    return e.json(200, { ok: true, counts: counts, mine: mine });
  } catch (err) {
    console.log("[commentreactions] engagement 异常: " + err);
    return e.json(500, { ok: false, error: "评论互动读取失败" });
  }
});
