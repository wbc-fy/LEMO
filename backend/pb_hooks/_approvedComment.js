function publish(e){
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
    const title = kit && post.getBool("siteCatalog") ? label : post.getString(owned ? "modelName" : kit ? "name" : "title") || label;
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
  }
}
module.exports={publish};
