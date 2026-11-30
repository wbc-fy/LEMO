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
  /* 白名单必须写在 handler 内联：pb_hooks 的顶层变量在 handler 里不可见（铁律：自包含） */
  const allowedEmojis = ["", "❤️", "😂", "👍", "😮", "😢"];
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
  if (comment.getString("postId") !== postId) {
    throw new BadRequestError("评论不属于该帖子");
  }
  e.next();
}, "comment_reactions");

routerAdd("GET", "/api/lemo/comment-engagement", (e) => {
  try {
    const query = e.requestInfo().query || {};
    const postId = String(query.postId || "");
    if (!postId) return e.json(400, { ok: false, error: "缺少 postId" });

    let me = "";
    try {
      const auth = e.auth;
      if (auth && auth.collection().name === "users") me = auth.id;
    } catch (err) {
      me = ""; // 游客/其他集合 token：只拿公开计数
    }

    const counts = {};
    const mine = {};
    const PAGE = 500;
    /* 遍历到最后一页为止（不再设固定页数上限，避免把部分结果当完整结果）。
       仅保留一个防失控的硬上限：50 万行仍未遍历完 → 明确报错，不静默截断。 */
    let offset = 0;
    let guard = 0;
    while (true) {
      const rows = e.app.findRecordsByFilter(
        "comment_reactions",
        "postId = {:p}",
        "id",
        PAGE,
        offset,
        { p: postId }
      );
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r) continue;
        const commentId = r.getString("commentId");
        if (!commentId) continue;
        const emoji = r.getString("emoji");
        let cell = counts[commentId];
        if (!cell) {
          cell = { likes: 0, reactions: {} };
          counts[commentId] = cell;
        }
        if (emoji) {
          cell.reactions[emoji] = (cell.reactions[emoji] || 0) + 1;
        } else {
          cell.likes = (cell.likes || 0) + 1;
        }
        if (me && r.getString("ownerId") === me) {
          let m = mine[commentId];
          if (!m) {
            m = { liked: false, reactions: [] };
            mine[commentId] = m;
          }
          if (!emoji) m.liked = true;
          else if (m.reactions.indexOf(emoji) === -1) m.reactions.push(emoji);
        }
      }
      if (rows.length < PAGE) break;
      offset += PAGE;
      guard += 1;
      if (guard >= 1000) {
        return e.json(503, { ok: false, error: "评论互动数据过大，请稍后再试" });
      }
    }
    return e.json(200, { ok: true, counts: counts, mine: mine });
  } catch (err) {
    console.log("[commentreactions] engagement 异常: " + err);
    return e.json(500, { ok: false, error: String(err) });
  }
});
