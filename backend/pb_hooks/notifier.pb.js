/// <reference path="../pb_data/types.d.ts" />
/**
 * 评论/关注事件处理器（通知生成 + 撤回，本文件独占 comments/follows 两集合事件）。
 * 批次4 首创；批次5③ 兑现两条 backlog：通知聚合去重（follows）+ 撤回（取关/删评论）。
 *
 * ⚠️ 单注册铁律（LESSONS §八.8）：同 (事件,集合tag) 在全部 pb_hooks 里只有第一个
 *   注册生效——user_interactions 归 interactions.pb.js；comments/follows 的
 *   Create/Delete 归本文件。新增处理器前先 grep 全部 pb_hooks 查 (事件,tag) 冲突！
 *
 * 设计（批次5 语义）：
 *   - 通知是服务端事实：客户端零写入（迁移 1792441601 create 规则仅超管），本钩子
 *     e.app.save 直写；写库即触发 realtime 广播（list/view 规则限定只有接收者
 *     本人的登录订阅会话能收到）；
 *   - 接收者守卫：recipient 必须是真实存在的 users 行——批次5 种子帖（p2-p10 等）
 *     authorId 是 mock 串（u2-u5），无对应 PB 用户，跳过防垃圾通知行；
 *   - actor 守卫：actor 也必须是真实 users 行——种子评论 authorId="seed"（哨兵，
 *     迁移 1792528003：comments.authorId 是 required text 拒空串）无对应用户 →
 *     不产生通知；已删用户同理跳过（"乐模用户 评论了你" 属无主垃圾信息）；
 *   - follow 通知聚合去重：键 (ownerId, kind=follow, actorId)——follow 通知无
 *     postId，三元已唯一。关注→取关→再关注刷新既有行不重复刷屏（time=now、
 *     actorName/actorAvatar 随改名重取；realtime 广播 update）；取关按同键查行
 *     删除=撤回（realtime delete → 前端实时移除）。存量批次4 srv_ 行 actorId=""
 *     永不匹配聚合键，新事件正常建行，无破坏（迁移 1792528001 头注释同款）；
 *   - comment 通知不聚合（每条评论文本独立，合并会丢信息）；撤回走精确映射：
 *     通知行 legacyId = "srv_" + 源评论行 id → 删评论时按 legacyId 查行删除；
 *   - actor 信息实时从 users 行取：name 缺省回落 handle；avatarStyle 是 json 列，
 *     ⚠️ record.get(json列) 返回字节数组（探针实证），必须 publicExport() 取干净
 *     对象（types.d.ts L13422 返回 dict，LESSONS §八.8）；
 *   - handler 运行期隔离作用域（顶层函数不可见）→ 全内联 + 整体 try/catch 吞错
 *     只 console.log（副作用失败绝不阻断评论/关注本体，不 400 回滚源请求）；
 *   - finally e.next() 续钩子链：realtime 广播处理器在后，不调则本集合事件永不
 *     广播且零日志（§八.8-④）；早退 return 同样截断 → finally 覆盖所有出口。
 */

/* ① Create×comments：新评论 → 帖子作者收 "comment" 通知（不聚合，legacyId 可溯源） */
onRecordAfterCreateSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const actorId = rec.getString("authorId");
    const postId = rec.getString("postId");
    if (!actorId || !postId) return;

    // actor 守卫："seed" 哨兵/已删用户查无行 → 不产生通知
    let actor = null;
    try {
      actor = e.app.findRecordById("users", actorId);
    } catch (err) {
      return;
    }

    let post = null;
    try {
      post = e.app.findFirstRecordByFilter("posts", "legacyId={:id}", { id: postId });
    } catch (err) {
      post = null;
    }
    if (!post) return; // 帖无服务端行：防御性跳过（批次5 种子后远程帖都有行）
    const recipient = post.getString("authorId");
    if (!recipient || recipient === actorId) return; // 自评论不通知
    // 接收者守卫：种子帖的 mock authorId（u2-u5）无 users 行 → 跳过
    try {
      e.app.findRecordById("users", recipient);
    } catch (err) {
      return;
    }

    const actorName = actor.getString("name") || actor.getString("handle") || "乐模用户";
    let actorAvatar = null;
    const pub = actor.publicExport();
    if (pub && pub.avatarStyle) actorAvatar = pub.avatarStyle;

    const title = post.getString("title") || "帖子";
    const col = e.app.findCollectionByNameOrId("notifications");
    e.app.save(new Record(col, {
      legacyId: "srv_" + rec.id, // 全局唯一且可溯源：删评论 → 凭此精确撤回
      kind: "comment",
      actorId: actorId, // 批次5 新列（迁移 1792528001）
      actorName: actorName,
      actorAvatar: actorAvatar,
      text: actorName + " 评论了你的帖子《" + title + "》",
      time: new Date().toISOString(),
      ownerId: recipient,
      postId: postId,
    }));
  } catch (err) {
    console.log("[notifier] 评论通知失败: " + err); // 不上抛：通知失败不回滚评论
  } finally {
    // ⚠️ 必须续链：核心 realtime 广播处理器在本链后续，不调 e.next() 则 comments
    //   CREATE 永不广播（CommentSection realtime 假死）；finally 覆盖所有早退路径。
    e.next();
  }
}, "comments");

/* ② Delete×comments：删评论 → 按 legacyId="srv_"+评论id 精确撤回通知行
      （查无行静默跳过——接收者非真实用户/自评论时当初就没建通知） */
onRecordAfterDeleteSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    let notif = null;
    try {
      notif = e.app.findFirstRecordByFilter(
        "notifications",
        "legacyId={:lid}",
        { lid: "srv_" + rec.id },
      );
    } catch (err) {
      notif = null;
    }
    if (notif) e.app.delete(notif);
  } catch (err) {
    console.log("[notifier] 评论通知撤回失败: " + err);
  } finally {
    e.next(); // 续钩子链：comments DELETE 广播（前端实时移除评论）
  }
}, "comments");

/* ③ Create×follows：新关注 → 被关注人收 "follow" 通知（聚合去重，见头注释） */
onRecordAfterCreateSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const actorId = rec.getString("ownerId");
    const recipient = rec.getString("targetId");
    if (!actorId || !recipient || recipient === actorId) return;

    // actor 守卫（关注必经登录，防御性：已删用户不产生通知）
    let actor = null;
    try {
      actor = e.app.findRecordById("users", actorId);
    } catch (err) {
      return;
    }
    // 接收者守卫：target 必须真实用户
    try {
      e.app.findRecordById("users", recipient);
    } catch (err) {
      return;
    }

    const actorName = actor.getString("name") || actor.getString("handle") || "乐模用户";
    let actorAvatar = null;
    const pub = actor.publicExport();
    if (pub && pub.avatarStyle) actorAvatar = pub.avatarStyle;
    const now = new Date().toISOString();
    const text = actorName + " 关注了你";

    // 聚合去重：同 (ownerId,kind=follow,actorId) 已有行 → 刷新既有行不新建
    let existing = null;
    try {
      existing = e.app.findFirstRecordByFilter(
        "notifications",
        "ownerId={:o} && kind={:k} && actorId={:a}",
        { o: recipient, k: "follow", a: actorId },
      );
    } catch (err) {
      existing = null; // 无行 = 首次
    }

    if (existing) {
      existing.set("actorName", actorName);
      if (actorAvatar !== null) existing.set("actorAvatar", actorAvatar);
      existing.set("text", text);
      existing.set("time", now);
      e.app.save(existing); // realtime 广播 update 事件（前端原地替换）
    } else {
      const col = e.app.findCollectionByNameOrId("notifications");
      e.app.save(new Record(col, {
        legacyId: "srv_" + rec.id,
        kind: "follow",
        actorId: actorId,
        actorName: actorName,
        actorAvatar: actorAvatar,
        text: text,
        time: now,
        ownerId: recipient,
      }));
    }
  } catch (err) {
    console.log("[notifier] 关注通知失败: " + err);
  } finally {
    e.next(); // 续钩子链（realtime 广播在后），覆盖所有早退路径（LESSONS §八.8-④）
  }
}, "follows");

/* ④ Delete×follows：取关 → 按聚合键撤回 follow 通知（realtime delete → 前端移除） */
onRecordAfterDeleteSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const actorId = rec.getString("ownerId");
    const recipient = rec.getString("targetId");
    if (!actorId || !recipient || recipient === actorId) return;
    let notif = null;
    try {
      notif = e.app.findFirstRecordByFilter(
        "notifications",
        "ownerId={:o} && kind={:k} && actorId={:a}",
        { o: recipient, k: "follow", a: actorId },
      );
    } catch (err) {
      notif = null;
    }
    if (notif) {
      try {
        e.app.delete(notif);
      } catch (err) {
        console.log("[notifier] 关注通知撤回失败: " + err);
      }
    }
  } catch (err) {
    console.log("[notifier] 取关撤回处理失败: " + err);
  } finally {
    e.next(); // 续钩子链：follows DELETE 广播（FollowButton/粉丝数实时更新）
  }
}, "follows");
