// moderation.pb.js 负责注册。请求状态只在调用期间持有。
function review(e) {
  const shared = typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" &&
    $os.getenv("LEMO_EDITION") === "legacy" && e.auth && !e.auth.isSuperuser();
  require(__hooks + "/_edition.js").guardWrite(e, false);
  // 超管豁免（管理端处置/修种子不被词表锁死）。置于 try 之外：e.next() 的下游
  // 错误须原样上抛，不能被检查 catch 吞掉后二次 next（双 next = 链错乱）。
  const superuser = !!(e.auth && e.auth.isSuperuser());
  if (e.collection.name !== "posts" || e.record.getString("status") !== "draft")
    require(__hooks + "/_phoneGate.js").check(e.auth);
  if (superuser && e.collection?.name !== "comments") {
    /* R-11：超管/运营代发帖子不拦配额，但带图时照常结算入账（comments 无媒体字段）。 */
    require(__hooks + "/_mediaquota.js").commit(e, "create");
    return;
  }
  // 批次11②：posts 特权/计数字段压制——非管理员创建一律压默认值（guard 注册压制同款；
  // 管理员放行：置顶/加精帖可由 /admin 直造。独立 try：压制异常不连累敏感词检查）
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  // 批次13② 职责四：封禁写拦截（分支链最前——被封禁者不应再收到内容级反馈）。
  // e.auth 判空：Request 钩子先于 API 规则执行，匿名请求也会进 handler（规则自会拒，
  // 此处跳过）；admin/超管豁免同上。bannedUntil 字符串字典序比较（PB UTC 定长格式，
  // 字典序=时间序；空串视同永久）。判定自身异常放行+日志（可用性优先既有教义）。
  let banMsg = "";
  try {
    if (e.auth && !admin && e.auth.getBool("isBanned")) {
      const until = e.auth.getString("bannedUntil") || "";
      const nowPB = new Date().toISOString().slice(0, 19).replace("T", " ");
      if (!until || until >= nowPB) banMsg = "账号已被封禁";
    }
  } catch (err) {
    /* R-05 复审：封禁是权限边界，判定异常不得放行。 */
    console.log("[moderation] 封禁判定异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验账号状态，请稍后重试");
  }
  if (banMsg && !superuser) {
    throw new BadRequestError(banMsg, null);
  }
  /* R-12 复审：账号级 + 目标级业务限流（封禁之后、内容校验之前）。
     计数落在独立原子表 rate_counters（迁移 1798800000）：每条判定 = 单条
     `INSERT … ON CONFLICT(bucket,windowStart) DO UPDATE SET count=count+1
      WHERE count < {:limit}`，rowsAffected=0 即超额 → 429。**不再按 comments /
     private_messages 业务记录计数**——用户或管理员删除记录后计数会归零，
     「删了再发」可无限绕过（本批复审的缺陷本体）。
     窗口由服务端按固定长度向下取整，不接受客户端输入；阈值 LEMO_LIMIT_* 可覆盖。
     SQL/查询异常按 fail-closed 503 拒绝（限流层故障不退化为无限流）。
     超管豁免；isAdmin 与既有语义保持一致——不豁免业务限流。 */
  try {
    const rrec = e.record;
    const rcol = e.collection ? String(e.collection.name) : "";
    if (e.auth && !superuser && rrec) {
      const rates = require(__hooks + "/_ratecounters.js");
      const risk = require(__hooks + "/_communitylimits.js");
      if (rcol === "posts") {
        rates.enforce(e, [{
          bucket: "post:user:" + e.auth.id, windowSeconds: 600, limitEnv: "LEMO_LIMIT_POST_PER_10MIN",
          fallback: 15, message: "创建笔记太频繁，请稍后再试",
        }].concat(risk.duplicate(e, rcol)));
      } else if (rcol === "comments") {
        const entries = [{
          bucket: "comment:user:" + e.auth.id,
          windowSeconds: 60,
          limitEnv: "LEMO_LIMIT_COMMENT_PER_MIN",
          fallback: 10,
          message: "评论太频繁，请稍后再试",
        }];
        /* 目标桶只在 postId 可解析时占位：空目标随后会以 400 拒绝，
           不该把无效请求计进公共的 "comment:target:" 桶 */
        const postId = rrec.getString("postId") || "";
        if (postId) {
          entries.push({
            bucket: "comment:target:" + postId,
            windowSeconds: 60 * 60,
            limitEnv: "LEMO_LIMIT_COMMENT_TARGET_PER_HOUR",
            fallback: 60,
            message: "这个作品的评论太频繁，请稍后再试",
          });
        }
        rates.enforce(e, entries.concat(risk.duplicate(e, rcol)));
      } else if (rcol === "private_messages") {
        require(__hooks+"/_dm.js").enforce(e,rrec);
      }
    }
  } catch (err) {
    if (err && err.status === 429) {
      require(__hooks + "/_communitylimits.js").noteBlock(e);
      throw err;
    }
    console.log("[moderation] 业务限流检查异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验操作频率，请稍后重试");
  }
  try {
    const prec = e.record;
    const pcol = e.collection ? String(e.collection.name) : "";
    if (prec && pcol === "posts" && !admin && e.auth) {
      prec.set("pinned", false);
      prec.set("essence", false);
      prec.set("likes", 0);
      prec.set("views", 0);
      prec.set("repliesCount", 0);
      /* R-20/R-21（2026-12-07 复核）：排序键与广告标识也是客户端可自带字段。
         time/lastReplyTime 是列表排序键（SORT_MAP："-pinned,-time" /
         "-pinned,-lastReplyTime"），自带 2099 年 = 置顶刷量；isAd/adLabel 决定
         论坛流 isAd!=true 过滤与「广告/赞助」徽标 = 可伪装官方广告或自隐身。
         非管理员一律由服务端写当前时刻与安全默认值（管理员直造官方广告需保留）。 */
      const nowIso = new Date().toISOString();
      prec.set("time", nowIso);
      prec.set("lastReplyTime", nowIso);
      prec.set("isAd", false);
      prec.set("adLabel", "");
      /* R-02：作者身份由服务端钉死；客户端自带的 authorId/authorName/authorAvatar/
         authorHandle 一律覆盖。overlayAuthors 只在 authorId 命中真实用户时覆盖快照，
         所以这里必须同时写快照，才能堵住“不存在的 authorId + 官方昵称”的冒名。 */
      prec.set("authorId", e.auth.id);
      prec.set("authorName", e.auth.getString("name") || e.auth.getString("handle") || "乐模用户");
      prec.set("authorHandle", e.auth.getString("handle"));
      prec.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
    }
  } catch (err) {
    /* R-02 复审：作者/运营字段压制失败不得带着客户端值落库。 */
    console.log("[moderation] posts create 特权压制异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验帖子权限，请稍后重试");
  }
  // 批次12③ 职责三：私信拉黑双向校验（先于敏感词）。findFirstRecordByFilter 一次
  // 命中双向（blockerId/blockedId 两个析取支都走 idx_ub_blocker_blocked 复合索引），
  // 无行放行，查询异常拒绝；命中按 blockerId 归属区分文案。
  // 拒绝分支 throw 不 next = §八.20 例外同款（Request 链拒绝无广播义务）。
  if(e.collection.name==="private_messages"&&require(__hooks+"/_youth.js").blocked(e.app,e.record.getString("recipientId")))throw new ForbiddenError("对方拒收你的私信");
  let blockMsg = "";
  try {
    const brec = e.record;
    const bcol = e.collection ? String(e.collection.name) : "";
    if (brec && bcol === "private_messages") {
      const a = brec.getString("senderId") || "";
      const b = brec.getString("recipientId") || "";
      if (a && b) {
        const blk=e.app.findRecordsByFilter("user_blocks",
          "(blockerId={:a} && blockedId={:b}) || (blockerId={:b} && blockedId={:a})","",1,0,{a:e.auth.id,b})[0];
        if (blk) {
          blockMsg = (blk.getString("blockerId") || "") === a
            ? "你已将对方加入黑名单，移除后才能发送"
            : "对方拒收你的私信";
        }
      }
    }
  } catch (err) {
    throw new ApiError(503,"暂时无法校验私信权限");
  }
  if (blockMsg) {
    throw new BadRequestError(blockMsg, null);
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts") {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags"); // json 列：数组或 null
      text += "\n" + (Array.isArray(tags) ? tags.join("\n") : rec.getString("tags"));
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    } else if (rec && colName === "private_messages") {
      // 批次12③：私信正文（拉黑校验已在上方先行，此处只查内容词）
      text = rec.getString("text") || "";
    }
    if (text) {
      hitWord = require(__hooks + "/_wordFilter.js").match(e.app, text);
    }
  } catch (err) {
    // 词表异常时阻止写入。
    throw new ApiError(503, "暂时无法审核，请稍后重试");
  }
  if (hitWord && !superuser) {
    // 拒绝分支：不调 e.next()（链截断=核心持久化不执行），throw → 源请求 400
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  if (e.collection && e.collection.name === "comments") {
    if (!e.auth || (!superuser && e.auth.collection().name !== "users")) {
      throw new BadRequestError("请登录后发表评论");
    }
    const rec = e.record;
    let actor = e.auth;
    if (superuser) {
      const authors = e.app.findRecordsByFilter("users", "id={:id}", "", 1, 0, { id: rec.getString("authorId") });
      if (!authors.length) throw new BadRequestError("评论作者不存在");
      actor = authors[0];
    }
    const submittedKind = rec.getString("targetType");
    const kind = submittedKind || "post";
    const targetId = rec.getString("postId");
    if (kind !== "post" && kind !== "mod_part" && kind !== "kit" && kind !== "owned") throw new BadRequestError("评论目标类型无效");
    let target;
    try {
      if (kind === "post") {
        const posts = e.app.findRecordsByFilter("posts", "legacyId={:id}", "", 2, 0, { id: targetId });
        if (posts.length !== 1) throw new Error("帖子编号不可解析");
        target = posts[0];
      } else {
        // 共享型号在下方真正保存前向公开工具库核对，和评论一起提交。
        target = shared && (kind === "kit" || kind === "owned") ? { id: targetId } :
          e.app.findRecordById(kind === "owned" ? "owned_models" : kind === "kit" ? "kits" : "mod_parts", targetId);
      }
    } catch (err) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    if (!shared && kind === "owned" && (!target.getBool("isPublic") || target.getString("reviewKey") || target.getBool("commentsClosed") || !e.app.canAccessRecord(target, e.requestInfo(), target.collection().viewRule))) throw new BadRequestError("藏品不可见或已关闭留言");
    if (kind !== "kit" && kind !== "owned" && target.getString("status") !== "published" &&
        (kind === "mod_part" || (target.getString("authorId") !== e.auth.id && !admin && !superuser))) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    const youth=require(__hooks+"/_youth.js");
    if(kind!=="kit" && !(shared && kind==="owned") && youth.blocked(e.app,target.getString(kind==="owned"?"ownerId":"authorId")))throw new ForbiddenError("评论已关闭");
    if (submittedKind || !superuser) rec.set("targetType", kind);
    rec.set("postRecord", kind === "post" ? target.id : "");
    rec.set("ownedRecord", kind === "owned" ? target.id : "");
    rec.set("kitRecord", kind === "kit" ? (shared ? target.id.replace(/^kit:/,"") : target.id) : "");
    rec.set("partRecord", kind === "mod_part" ? target.id : "");
    rec.set("authorId", actor.id);
    rec.set("authorName", actor.getString("name") || actor.getString("handle") || "乐模用户");
    rec.set("authorHandle", actor.getString("handle"));
    rec.set("authorAvatar", actor.publicExport().avatarStyle || null);
    if (!rec.getString("legacyId")) rec.set("legacyId", $security.randomString(24));
    const parentId = rec.getString("parentId");
    const targetFilter = kind === "post" ? "(targetType='' || targetType='post')" : "targetType='" + kind + "'";
    if (parentId) {
      let parent;
      try {
        parent = e.app.findFirstRecordByFilter("comments", "legacyId={:parent} && postId={:id} && " + targetFilter, { parent: parentId, id: targetId });
      } catch (err) {
        throw new BadRequestError("父评论不属于当前作品");
      }
      if (parent.getString("parentId") || parentId === rec.getString("legacyId")) {
        throw new BadRequestError("请回复当前作品的顶层评论");
      }
      if(youth.blocked(e.app,parent.getString("authorId")))throw new ForbiddenError("回复已关闭");
      const handle = rec.getString("replyToHandle");
      if (handle && handle !== parent.getString("authorHandle")) {
        const participants = e.app.findRecordsByFilter(
          "comments", "parentId={:parent} && postId={:id} && authorHandle={:handle} && " + targetFilter,
          "", 1, 0, { parent: parentId, id: targetId, handle }
        );
        if (!participants.length) rec.set("replyToHandle", "");
        else if(youth.blocked(e.app,participants[0].getString("authorId")))throw new ForbiddenError("回复已关闭");
      }
    } else {
      rec.set("replyToHandle", "");
    }
  }
  /* R-11：帖子配图计入用户媒体总容量（create/update 同一入口：原子预留 → 放行 → 结算）。
     comments/private_messages 无媒体字段，commit 内部直接续链。 */
  if (e.auth && !e.auth.isSuperuser() && e.collection.name === "posts") require(__hooks + "/_copyright.js").guard(e, false, false);
  if (!superuser) require(__hooks + "/_patrol.js").content(e, false);
  const owned = shared && e.collection.name === "comments" && e.record.getString("targetType") === "owned";
  if (shared && e.collection.name === "posts") require(__hooks + "/_siteCatalog.js").post(e,false);
  const kit = shared && (e.collection.name === "posts" ? e.record.getString("kitId") :
    e.collection.name === "comments" && e.record.getString("targetType") === "kit" && e.record.getString("postId"));
  const write = owned ? () => require(__hooks + "/_sharedOwned.js").withOwned(e,e.record.getString("postId")) :
    kit ? () => require(__hooks + "/_sharedAccount.js").withKit(e,kit) : undefined;
  require(__hooks + "/_mediaquota.js").commit(e, "create", write);
  if (!superuser && e.collection.name !== "private_messages") require(__hooks + "/_ipRegion.js").remember(e);
}

module.exports = { review };
