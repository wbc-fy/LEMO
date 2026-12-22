/// <reference path="../pb_data/types.d.ts" />
/**
 * 评论/关注事件处理器（通知生成 + 撤回 + 顶帖计数 + 楼中楼级联，本文件独占
 * comments/follows 两集合 After 系事件）。
 * 批次4 首创；批次5③ 通知聚合去重+撤回；批次9 重排：顶帖计数、楼中楼通知分流、
 *   @提及通知、删评论级联删子回复。
 *
 * ⚠️ 单注册铁律（LESSONS §八.8）：同 (事件,集合tag) 在全部 pb_hooks 里只有第一个
 *   注册生效——user_interactions 归 interactions.pb.js；comments/follows 的
 *   Create/Delete 归本文件。新增处理器前先 grep 全部 pb_hooks 查 (事件,tag) 冲突！
 *
 * 设计（批次5+批次9 语义）：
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
 *   - comment 通知不聚合（每条评论文本独立，合并会丢信息）；撤回走前缀匹配：
 *     通知行 legacyId = "srv_"+源评论行 id（提及行再拼 "_m"+handle）→ 删评论时
 *     遍历 notifications 按 legacyId 前缀删（主行+全部提及行一次清；15 位随机 id
 *     前缀碰撞概率可忽略）；
 *   - 批次9 顶帖：评论 Create 先查 post（守卫 + 只读取 title/authorId），计数写于
 *     P0-3 起改为 raw 单语句 UPDATE（lastReplyTime=now、repliesCount 表达式自增，
 *     不再 JS 读-改-写）——仍独立于通知成败（探针实证 2026-10-20：app.save 只走 After
 *     系现无注册者、不走 Request 系 → moderation 的 posts UpdateRequest 不会
 *     回滚顶帖）；Delete 时 repliesCount−1 封底 0，**lastReplyTime 不回退**
 *     （顶帖不因删评论撤销，贴吧同语义）；
 *   - 批次9 楼中楼通知分流：parentId 非空 → 通知**被回复者**（replyToHandle 解析
 *     users 行；解析不到回落父楼层作者；楼层也查无则不通知）；parentId 空 → 通知
 *     帖作者（批次4 文案不变）。自回复不通知；
 *   - 批次9 @提及：正文 /@([a-z0-9_]{3,20})/gi 解析，去重取前 5，命中真实 users
 *     行且非本人且非本条评论已通知者 → kind=comment 通知（legacyId 拼 "_m"+handle
 *     供前缀撤回）；@ 前是 [a-z0-9_.] 判邮箱局部串误命中跳过（foo@bar.com 不通知
 *     handle=bar 的用户）；@不存在 handle 静默；
 *   - 批次9 级联删子回复：删楼层时遍历 comments 找 parentId=本行 legacyId 的子行
 *     逐个 e.app.delete——探针实证重入：子行 delete 重入本 handler，各自完成撤回+
 *     减数；嵌套仅一层天然终止；parentId===自身 legacyId 的行跳过防自引用环；
 *   - actor 信息实时从 users 行取：name 缺省回落 handle；avatarStyle 是 json 列，
 *     ⚠️ record.get(json列) 返回字节数组（探针实证），必须 publicExport() 取干净
 *     对象（types.d.ts L13422 返回 dict，LESSONS §八.8）；
 *   - handler 运行期隔离作用域（顶层函数不可见）→ 全内联 + 整体 try/catch 吞错
 *     只 console.log（副作用失败绝不阻断评论/关注本体，不 400 回滚源请求）；
 *   - finally e.next() 续钩子链：realtime 广播处理器在后，不调则本集合事件永不
 *     广播且零日志（§八.8-④）；早退 return 同样截断 → finally 覆盖所有出口；
 *   - 遍历范式：findAllRecords 不吃 filter 串（探针实证 TypeError: could not
 *     convert ... to dbx.Expression）→ 全表遍历 + JS 谓词（演示规模无压力）。
 */

/* ① Create×comments：顶帖计数（独立于通知）→ 主通知分流（楼中楼=被回复者/顶层=帖作者）
      → @提及通知（≤5、邮箱排除、自提及与已通知者跳过） */
onRecordAfterCreateSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const actorId = rec.getString("authorId");
    const postId = rec.getString("postId");
    if (!actorId || !postId) return;
    const kind = rec.getString("targetType") || "post";
    if (kind !== "post" && kind !== "mod_part" && kind !== "kit" && kind !== "owned") return;
    const owned = kind === "owned";
    const kit = kind === "kit";
    const modPart = kind === "mod_part";

    // 按迁移写入的关系行定位目标，避免重复业务编号串到其他帖子。
    const targetRow = rec.getString(owned ? "ownedRecord" : kit ? "kitRecord" : modPart ? "partRecord" : "postRecord");
    if (!targetRow) return;
    let post = null;
    try {
      post = e.app.findRecordById(owned ? "owned_models" : kit ? "kits" : modPart ? "mod_parts" : "posts", targetRow);
    } catch (err) {
      post = null;
    }
    if (!post) return; // 帖无服务端行：防御性跳过（批次5 种子后远程帖都有行）
    // P0-3 原子化：单条 UPDATE 同时写 lastReplyTime 与 repliesCount 自增，
    //   不在 JS 里读旧值（并发评论会丢计数）。post 变量此后只作只读用途。
    if (!kit && !owned) try {
      e.app
        .db()
        .newQuery(
          modPart
            ? "UPDATE mod_parts SET commentCount = COALESCE(commentCount, 0) + 1 WHERE id = {:lid}"
            : "UPDATE `posts` SET `lastReplyTime` = {:now}, `repliesCount` = COALESCE(`repliesCount`, 0) + 1 WHERE `id` = {:lid}",
        )
        .bind(modPart ? { lid: targetRow } : { now: new Date().toISOString(), lid: targetRow })
        .execute();
    } catch (err) {
      console.log("[notifier] 顶帖计数失败: " + err);
    }

    // 非公开目标允许所有者或管理员评论，通知不向外传递该目标。
    const status = post.getString("status");
    if (!owned && status && status !== "published") return;

    // actor 守卫："seed" 哨兵/已删用户查无行 → 不产生通知（顶帖已完成，不受影响）
    let actor = null;
    try {
      actor = e.app.findRecordById("users", actorId);
    } catch (err) {
      return;
    }
    const actorName = actor.getString("name") || actor.getString("handle") || "乐模用户";
    const actorHandle = actor.getString("handle");
    let actorAvatar = null;
    const pub = actor.publicExport();
    if (pub && pub.avatarStyle) actorAvatar = pub.avatarStyle;

    const col = e.app.findCollectionByNameOrId("notifications");
    const now = new Date().toISOString();
    const label = owned ? "藏品" : kit ? "模型" : modPart ? "改件" : "帖子";
    const title = post.getString(owned ? "modelName" : kit ? "name" : "title") || label;
    const notified = {}; // 同条评论内去重：主通知与提及同一个人只建一行

    // 主通知分流：楼中楼 → 被回复者（replyToHandle → users 行；查无回落父楼层作者）；
    //   顶层楼层 → 帖作者（批次4 文案）
    let recipient = "";
    let text = "";
    const parentId = rec.getString("parentId");
    if (parentId) {
      let target = null;
      const replyToHandle = rec.getString("replyToHandle");
      if (replyToHandle) {
        try {
          target = e.app.findFirstRecordByFilter("users", "handle={:h}", { h: replyToHandle });
        } catch (err) {
          target = null;
        }
      }
      if (!target) {
        let floor = null;
        try {
          const targetFilter = kind === "owned" ? "targetType='owned'" : kind === "kit" ? "targetType='kit'" : modPart ? "targetType='mod_part'" : "(targetType='' || targetType='post')";
          floor = e.app.findFirstRecordByFilter("comments", "legacyId={:p} && postId={:target} && " + targetFilter, { p: parentId, target: postId });
        } catch (err) {
          floor = null;
        }
        if (floor) {
          try {
            target = e.app.findRecordById("users", floor.getString("authorId"));
          } catch (err) {
            target = null;
          }
        }
      }
      if (target) {
        recipient = target.id;
        text = actorName + " 回复了你的评论";
      }
    } else {
      recipient = owned ? post.getString("ownerId") : kit ? "" : post.getString("authorId");
      text = actorName + " 评论了你的" + label + "《" + title + "》";
    }
    if (recipient === actorId) recipient = ""; // 自回复/自评论不通知
    if (recipient) {
      try {
        e.app.findRecordById("users", recipient); // 接收者守卫：seed 帖 mock authorId 无行
      } catch (err) {
        recipient = "";
      }
    }
    if (recipient) {
      notified[recipient] = true;
      e.app.save(new Record(col, {
        legacyId: "srv_" + rec.id, // 全局唯一且可溯源：删评论凭前缀精确撤回
        kind: "comment",
        actorId: actorId, // 批次5 新列（迁移 1792528001）
        actorName: actorName,
        actorAvatar: actorAvatar,
        text: text,
        time: now,
        ownerId: recipient,
        postId: postId,
        targetType: kind,
      }));
    }

    // @提及：去重取前 5；邮箱局部串（@ 前是 [a-z0-9_.]）跳过；@不存在 handle 静默
    const src = rec.getString("text") || "";
    const re = /@([a-z0-9_]{3,20})/gi;
    let made = 0;
    let m;
    while ((m = re.exec(src)) !== null && made < 5) {
      const prev = m.index > 0 ? src.charAt(m.index - 1) : "";
      if (prev && /[a-z0-9_.]/i.test(prev)) continue; // foo@bar.com 不误命中
      const h = String(m[1]).toLowerCase();
      if (h === actorHandle) continue; // 自提及不通知
      let target = null;
      try {
        target = e.app.findFirstRecordByFilter("users", "handle={:h}", { h: h });
      } catch (err) {
        target = null;
      }
      if (!target) continue; // @不存在的 handle 静默
      if (notified[target.id]) continue; // 与主通知同人：不重复建行
      notified[target.id] = true;
      e.app.save(new Record(col, {
        legacyId: "srv_" + rec.id + "_m" + h, // 前缀撤回覆盖提及行
        kind: "comment",
        actorId: actorId,
        actorName: actorName,
        actorAvatar: actorAvatar,
        text: actorName + " 在评论中提到了你",
        time: now,
        ownerId: target.id,
        postId: postId,
        targetType: kind,
      }));
      made++;
    }
  } catch (err) {
    console.log("[notifier] 评论通知失败: " + err); // 不上抛：通知失败不回滚评论
  } finally {
    // ⚠️ 必须续链：核心 realtime 广播处理器在本链后续，不调 e.next() 则 comments
    //   CREATE 永不广播（CommentSection realtime 假死）；finally 覆盖所有早退路径。
    e.next();
  }
}, "comments");

/* ② Delete×comments：级联删楼中楼子回复（重入各自撤回+减数）→ repliesCount−1 封底 0
      （lastReplyTime 不回退）→ 前缀 srv_<id> 撤回主行+提及行 */
onRecordAfterDeleteSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const myLegacy = rec.getString("legacyId");
    const postId = rec.getString("postId");
    const kind = rec.getString("targetType") || "post";

    // 1) 级联：子行 delete 重入本 handler（探针实证），各自完成自己的撤回+减数
    if (myLegacy && (kind === "post" || kind === "mod_part" || kind === "kit" || kind === "owned")) {
      const targetFilter = kind === "owned" ? "targetType='owned'" : kind === "kit" ? "targetType='kit'" : kind === "mod_part" ? "targetType='mod_part'" : "(targetType='' || targetType='post')";
      const replies = e.app.findRecordsByFilter(
        "comments", "postId={:id} && parentId={:parent} && " + targetFilter, "", 0, 0, { id: postId, parent: myLegacy }
      );
      for (const reply of replies) {
        if (!reply || reply.id === rec.id) continue;
        try {
          e.app.delete(reply);
        } catch (err) {
          console.log("[notifier] 级联删子回复失败: " + err);
        }
      }
    }

    // 2) repliesCount−1 封底 0；lastReplyTime 不回退（顶帖不因删评论撤销，贴吧同语义）
    const targetRow = rec.getString(kind === "mod_part" ? "partRecord" : "postRecord");
    if (targetRow && (kind === "post" || kind === "mod_part")) {
      try {
        e.app
          .db()
          .newQuery(
            kind === "mod_part"
              ? "UPDATE mod_parts SET commentCount = MAX(COALESCE(commentCount, 0) - 1, 0) WHERE id = {:lid}"
              : "UPDATE `posts` SET `repliesCount` = MAX(COALESCE(`repliesCount`, 0) - 1, 0) WHERE `id` = {:lid}",
          )
          .bind({ lid: targetRow })
          .execute();
      } catch (err) {
        console.log("[notifier] 回复计数 -1 失败: " + err);
      }
    }

    // 3) 撤回：前缀 "srv_"+评论id 覆盖主行+_m 提及行（遍历——filter 串不被支持）
    const prefix = "srv_" + rec.id;
    const notifs = e.app.findAllRecords("notifications");
    for (const n of notifs) {
      if (!n) continue;
      const legacyId = n.getString("legacyId");
      if (legacyId === prefix || legacyId.startsWith(prefix + "_m")) {
        try {
          e.app.delete(n);
        } catch (err) { /* 行已无则跳过 */ }
      }
    }
  } catch (err) {
    console.log("[notifier] 评论删除处理失败: " + err);
  } finally {
    e.next(); // 续钩子链：comments DELETE 广播（前端实时移除评论，record 随行实证）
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
