/// <reference path="../pb_data/types.d.ts" />
/**
 * 帖子生命周期服务端钩子（迁移 1793132800 的配套）
 *
 * 两件事，都是「不能交给前端」的：
 *   ① 状态转移 → 给作者发通知。处置是管理员在后台点的，作者不在场；不发通知就是
 *      「帖子无声无息消失了」。kind 用 "system"（该枚举值 1792229127 建表时就有，
 *      schemas.ts / NotificationsLoader 的 📢 图标也已就绪，前端零改动）。
 *      通知行由 e.app.save 直写，绕开 notifications 的 createRule=null（仅超管）——
 *      与 notifier.pb.js 的关注/评论通知同款权限路径。
 *   ② 回收站 30 天到期 → 硬删。cronAdd 范式照 counters.pb.js:100 的 post_views_cleanup：
 *      handler 无事件参数、$app 全局取实例、**handler 自包含**（连常量都声明在体内，
 *      见下方 ⚠）、整体 try/catch（清理失败只记日志，次日重试，
 *      绝不影响主服务）。时间戳与备份 cron（17 3）和 post_views 清理（17 3）错开。
 *
 * 事件占位（红线：同一 (event, collection) 只能注册一次）：onRecordAfterUpdateSuccess
 *   在本仓库此前**无任何注册**（guard/moderation 用 *Request，interactions/notifier 用
 *   AfterCreate/AfterDelete），故本文件独立注册 posts 不冲突。
 */

/* ---------- ① Update×posts：状态转移通知作者 ---------- */
onRecordAfterUpdateSuccess((e) => {
  try {
    const rec = e.record;
    const orig = rec ? rec.original() : null;
    if (!orig) return;
    const before = orig.getString("status");
    const after = rec.getString("status");
    // 无 status（存量行/未参与生命周期的 PATCH）或状态没变 → 不是处置动作
    if (!after || before === after) return;
    const authorId = rec.getString("authorId");
    if (!authorId) return;

    const note = (rec.getString("modNote") || "").trim();
    let text = "";
    if (after === "draft") {
      // 退回（含 pending 复审不过再退回）；用户指定文案
      text = "你的稿件被管理员退回" + (note ? "：" + note : "");
    } else if (after === "removed") {
      text = "你的稿件已被移入回收站" + (note ? "：" + note : "");
    } else if (after === "published" && before === "pending") {
      text = "你的稿件已通过审核，重新发布成功";
    } else if (after === "published" && before === "removed") {
      text = "你的稿件已从回收站恢复";
    }
    // draft → pending 是作者自己点的重新发布，不给自己发通知
    if (!text) return;

    const col = e.app.findCollectionByNameOrId("notifications");
    e.app.save(
      new Record(col, {
        // 前缀沿用 notifier 的 "srv_<recordId>" 约定，尾部加时间戳保证同一帖多次处置不撞唯一键
        legacyId: "srv_" + rec.id + "_" + Date.now().toString(36),
        kind: "system",
        actorId: "",
        actorName: "乐模管理",
        text: text,
        time: new Date().toISOString(),
        ownerId: authorId,
        postId: rec.getString("legacyId"),
      })
    );
  } catch (err) {
    console.log("[lifecycle] 帖子状态转移通知失败（不影响主流程）: " + err);
  } finally {
    e.next(); // 续钩子链（realtime 广播在后），覆盖所有早退路径（LESSONS §八.8-④）
  }
}, "posts");

/* ---------- ② 回收站 30 天到期清理 ---------- */
/* PB 容器时区为 UTC：41 19 UTC = 北京时间次日 03:41（夜间窗口）。 */
cronAdd("removed_posts_purge", "41 19 * * *", () => {
  try {
    // ⚠ 常量必须声明在 handler 体内：handler 会被重编译进隔离上下文，只有体内闭包
    //   存活（LESSONS §八.8「handler 隔离作用域」记的是顶层 function 与 globalThis；
    //   2026-10-29 生产日志补第三种——顶层 const 同样 ReferenceError：本行若上移到
    //   文件顶层，回收站每晚抛错、一晚不清）。
    //   且离线 harness 是 vm.runInContext 整文件求值，闭包拿得到顶层 const →
    //   这条坑 npm test 恒绿抓不到，别把它"整理"回文件顶层。
    const RETENTION_DAYS = 30;
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    // 先按 status 收窄（行数本身受 30 天窗口封顶），日期比较放 JS 侧做——
    // PB filter 里的日期串格式不如 Date.parse 稳，写错会静默漏删或误删
    const rows = $app.findRecordsByFilter("posts", "status = 'removed'", "-removedAt", 500, 0);
    let purged = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const t = Date.parse(r.getString("removedAt") || "");
      // removedAt 缺失或不可解析 → **跳过不删**：宁可留一行等人工看，不可误删无时间戳的内容
      if (isNaN(t)) continue;
      if (t < cutoff) {
        try {
          $app.delete(r);
          purged++;
        } catch (err) { /* 已被删忽略 */ }
      }
    }
    if (purged > 0) {
      console.log("[lifecycle] 回收站清理 " + purged + " 帖（removedAt 超 " + RETENTION_DAYS + " 天）");
    }
  } catch (err) {
    console.log("[lifecycle] 回收站清理任务异常: " + err);
  }
});
