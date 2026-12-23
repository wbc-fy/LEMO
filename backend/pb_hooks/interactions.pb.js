/// <reference path="../pb_data/types.d.ts" />
/**
 * user_interactions 事件处理器（点赞/收藏的计数 + 通知，单文件独占本集合事件）。
 * 批次4 首创；批次5③ 兑现两条 backlog：通知聚合去重 + 取消互动撤回通知。
 *
 * ⚠️ 为什么计数和通知合在一个 handler（而不是拆 counters/notifier 两文件）：
 *   JSVM 实测（LESSONS §八.8）：同一 (事件, 集合tag) 在全部 pb_hooks 里只有第一个
 *   注册生效，第二个静默失效。因此按"事件源"组织文件：本文件独占 user_interactions
 *   的 Create/Delete；comments/follows 归 notifier.pb.js；views 上报路由归 counters.pb.js。
 *   新增处理器前先 grep 全部 pb_hooks 查 (事件,tag) 冲突！
 *
 * 其余铁律同 notifier.pb.js：handler 运行期隔离作用域（顶层函数不可见）→ 全内联；
 *   整体 try/catch 吞错只 console.log（副作用失败不阻断点赞本体，不 400 回滚源请求）；
 *   finally e.next() 续钩子链（realtime 广播在后，§八.8-④）；
 *   json 列（users.avatarStyle）经 publicExport() 取干净对象（get() 返回字节数组）。
 *
 * P0-3 计数写路径原子化（2026-10-22）：likes ±1 不再用 JS 读-改-写，改下
 *   `UPDATE posts SET likes = COALESCE(likes,0) ± ...` 单语句（e.app.db() 即
 *   types.d.ts L6241 App.db(): dbx.Builder，Query.bind/execute L4798/L4804）。
 *   raw UPDATE 不触发 record 钩子也不广播 realtime——本集合无 posts 订阅者
 *   （全站 subscribe 只挂 comments/notifications/users/private_messages），
 *   且计数本就由前端乐观更新 + 下次拉取取真值，语义无变化。
 *
 * 批次5③ 聚合去重设计：
 *   - 聚合键 = (ownerId, kind, actorId, postId)，actorId 列由迁移 1792528001 补；
 *   - create 时先查既有行：命中 → 刷新既有行（time=now、actorName/actorAvatar/text
 *     随改名重取），不新建——反复 点赞→取消→再点赞 不再刷屏（bump 语义：
 *     列表按 -created 排序位置不动，行内 time 文案更新；realtime 收到 update 事件）；
 *   - delete 时按同键查行删除 = 撤回通知（realtime delete 事件，前端从列表移除）；
 *   - 接收者守卫：recipient 必须是真实存在的 users 行——批次5 种子帖（p2-p10 等）
 *     authorId 是 mock 串（u2-u5），无对应 PB 用户，通知行对任何人都不可见，
 *     纯垃圾数据 → 跳过通知（计数①不受影响）；
 *   - 存量 srv_ 行 actorId=""（批次4 生成，不可回填）：永不匹配聚合键，新事件正常
 *     建行，无破坏（迁移 1792528001 头注释同款说明）。
 */

/* R-03：互动行的 ownerId 是行为归属，必须由服务端钉死。
   规则层已收紧为 ownerId=@request.auth.id；这里再做请求级覆盖，防未来规则漂移，
   并拒绝封禁期用户写互动（数据库触发器另有一道 INSERT 兜底）。 */
onRecordCreateRequest((e) => {
  if (!e.auth) {
    e.next(); // 规则会拒绝匿名
    return;
  }
  const rec = e.record;
  if (!rec) throw new BadRequestError("缺少互动记录", null);
  if (rec.getString("kind") === "like") {
    require(__hooks + "/_phoneGate.js").check(e.auth);
    require(__hooks + "/_patrol.js").guard(e.app, "reaction");
  }
  rec.set("ownerId", e.auth.id);
  let banned = false;
  try {
    if (e.auth.getBool("isBanned")) {
      const until = e.auth.getString("bannedUntil") || "";
      const now = new Date().toISOString().slice(0, 19).replace("T", " ");
      banned = !until || until >= now;
    }
  } catch (err) {
    console.log("[security] 封禁判定异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
  }
  if (banned) throw new BadRequestError("账号已被封禁", null);
  e.next();
}, "user_interactions");

onRecordAfterCreateSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const kind = rec.getString("kind");
    if (kind !== "like" && kind !== "fav") return;

    const actorId = rec.getString("ownerId");
    const postId = rec.getString("postId");
    if (!postId) return;

    let post = null;
    try {
      post = e.app.findFirstRecordByFilter("posts", "legacyId={:id}", { id: postId });
    } catch (err) {
      post = null; // 无行 / 查询失败
    }
    if (!post) return;

    // ① 计数：仅 like 动 posts.likes（fav 是收藏不是赞）
    //    P0-3 原子化：走 SQL 表达式自增，不在 JS 里读-改-写。
    //    理由：钩子按请求各自开写事务，`getInt()+1` 的读与写之间有窗口，并发点赞
    //    会静默丢更新（无报错、无日志、无法察觉）；`SET likes = likes + 1` 由
    //    SQLite 在语句级串行，从原理上不可能丢。COALESCE 兜 NULL：NumberField 无
    //    default 选项（迁移 1792700801 头注释），NULL+1 在 SQLite 恒为 NULL，
    //    不加兜底一次 NULL 就永久失去计数能力。
    if (kind === "like") {
      try {
        e.app
          .db()
          .newQuery("UPDATE `posts` SET `likes` = COALESCE(`likes`, 0) + 1 WHERE `legacyId` = {:lid}")
          .bind({ lid: postId })
          .execute();
      } catch (err) {
        console.log("[interactions] like +1 失败: " + err);
      }
    }

    // ② 通知：帖子作者收 like/favorite（自己互动自己的帖不通知）
    const recipient = post.getString("authorId");
    if (!recipient || recipient === actorId) return;
    // 接收者守卫：非真实用户（种子帖的 mock authorId）→ 不产垃圾通知行
    try {
      e.app.findRecordById("users", recipient);
    } catch (err) {
      return;
    }

    let actorName = "乐模用户";
    let actorAvatar = null;
    try {
      const u = e.app.findRecordById("users", actorId);
      if (u) {
        actorName = u.getString("name") || u.getString("handle") || "乐模用户";
        const pub = u.publicExport();
        if (pub && pub.avatarStyle) actorAvatar = pub.avatarStyle;
      }
    } catch (err) { /* 用户已删除等：用回落值 */ }

    const title = post.getString("title") || "帖子";
    const notifKind = kind === "like" ? "like" : "favorite";
    const text = kind === "like"
      ? actorName + " 赞了你的帖子《" + title + "》"
      : actorName + " 收藏了你的帖子《" + title + "》";
    const now = new Date().toISOString();

    // 聚合去重：同 (ownerId,kind,actorId,postId) 已有行 → 刷新既有行不新建
    let existing = null;
    try {
      existing = e.app.findFirstRecordByFilter(
        "notifications",
        "ownerId={:o} && kind={:k} && actorId={:a} && postId={:p}",
        { o: recipient, k: notifKind, a: actorId, p: postId },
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
        kind: notifKind,
        actorId: actorId,
        actorName: actorName,
        actorAvatar: actorAvatar,
        text: text,
        time: now,
        ownerId: recipient,
        postId: postId,
      }));
    }
  } catch (err) {
    console.log("[interactions] create 处理失败: " + err);
  } finally {
    e.next(); // 续钩子链：realtime 广播处理器在后，不调则本集合事件不广播（LESSONS §八.8-④）
  }
}, "user_interactions");

// 取消点赞/收藏 → likes -1（封底 0）+ 撤回对应通知（批次5③ backlog 兑现）
onRecordAfterDeleteSuccess((e) => {
  try {
    const rec = e.record;
    if (!rec) return;
    const kind = rec.getString("kind");
    if (kind !== "like" && kind !== "fav") return;
    const actorId = rec.getString("ownerId");
    const postId = rec.getString("postId");
    if (!postId) return;
    let post = null;
    try {
      post = e.app.findFirstRecordByFilter("posts", "legacyId={:id}", { id: postId });
    } catch (err) {
      post = null;
    }
    if (!post) return;

    // ① likes -1（仅 like；封底 0；P0-3 原子化同 create 分支，MAX 承担封底语义）
    if (kind === "like") {
      try {
        e.app
          .db()
          .newQuery("UPDATE `posts` SET `likes` = MAX(COALESCE(`likes`, 0) - 1, 0) WHERE `legacyId` = {:lid}")
          .bind({ lid: postId })
          .execute();
      } catch (err) {
        console.log("[interactions] like -1 失败: " + err);
      }
    }

    // ② 撤回通知：按聚合键 (ownerId,kind,actorId,postId) 查行删除
    //    （realtime 广播 delete 事件 → 前端列表实时移除；查无行静默跳过——
    //      接收者非真实用户/自己互动自己帖时当初就没建通知）
    const recipient = post.getString("authorId");
    if (!recipient || recipient === actorId) return;
    let notif = null;
    try {
      notif = e.app.findFirstRecordByFilter(
        "notifications",
        "ownerId={:o} && kind={:k} && actorId={:a} && postId={:p}",
        { o: recipient, k: kind === "like" ? "like" : "favorite", a: actorId, p: postId },
      );
    } catch (err) {
      notif = null;
    }
    if (notif) {
      try {
        e.app.delete(notif);
      } catch (err) {
        console.log("[interactions] 通知撤回失败: " + err);
      }
    }
  } catch (err) {
    console.log("[interactions] delete 处理失败: " + err);
  } finally {
    e.next(); // 续钩子链（LESSONS §八.8-④）
  }
}, "user_interactions");
