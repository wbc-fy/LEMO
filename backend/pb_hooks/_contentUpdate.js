// moderation.pb.js 负责注册。请求状态只在调用期间持有。
function review(e) {
  require(__hooks + "/_edition.js").guardWrite(e, true);
  // 超管豁免（同 create：置于 try 外，下游错误不被吞、不二次 next）
  if (e.auth && e.auth.isSuperuser()) {
    /* R-11：超管/运营改帖不拦配额，但换图时照常结算入账。 */
    require(__hooks + "/_mediaquota.js").commit(e, "update");
    return;
  }
  // 批次11②：posts 特权/计数字段越权静默回滚（updateRule 放宽后作者可 PATCH 整行）。
  // 改值续行语义（guard 职责一同款）：set 回 record.original() 原值后照常 e.next()——
  // 请求成功、正文编辑照常生效、前端无需区分错误形状（R6 缓解）。
  // 管理员放行（置顶/加精职能）；回滚基准是 original() 不是 originalCopy（红线5）。
  let admin = false;
  try { admin = !!(e.auth && e.auth.getBool("isAdmin")); } catch (err) { admin = false; }
  try {
    const rec0 = e.record;
    const col0 = e.collection ? String(e.collection.name) : "";
    if (rec0 && col0 === "posts" && !admin) {
      const orig0 = rec0.original();
      if (orig0) {
        rec0.set("pinned", orig0.get("pinned"));
        rec0.set("essence", orig0.get("essence"));
        rec0.set("likes", orig0.get("likes"));
        rec0.set("views", orig0.get("views"));
        rec0.set("repliesCount", orig0.get("repliesCount"));
        /* R-20/R-21（2026-12-07 复核）：排序键 time/lastReplyTime 与广告标识
           isAd/adLabel 同属客户端可 PATCH 的字段——改链（改值续行静默回滚）以库中原
           值为准，不抛错、正文编辑照常生效。lastReplyTime 由 notifier 用 e.app.save
           维护（不经 API 请求链），本回滚不与其互踩。 */
        rec0.set("time", orig0.get("time"));
        rec0.set("lastReplyTime", orig0.get("lastReplyTime"));
        rec0.set("isAd", orig0.get("isAd"));
        rec0.set("adLabel", orig0.get("adLabel"));
        /* R-02：作者/快照不可经更新体过户或改写；非管理员一律还原为库中原值，
           昵称/头像从当前 auth 行刷新（本人改名后编辑帖子仍然正确）。 */
        rec0.set("authorId", orig0.get("authorId"));
        if (e.auth) {
          rec0.set("authorName", e.auth.getString("name") || e.auth.getString("handle") || "乐模用户");
          rec0.set("authorHandle", e.auth.getString("handle"));
          rec0.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
        }
        // 生命周期三列（迁移 1793132800）：removedAt / modNote 是管理员专属处置痕迹，
        // 作者一律还原原值。status 只放行**一个**转移 = 作者把自己的草稿重新发布
        // （draft → pending）；其余全部还原，否则 removed→published（自恢复）、
        // published→draft（自隐身）、draft→published（跳过复审）都能一键绕过
        // 回收站与退回闸门（红线5 提权面同源）。
        rec0.set("removedAt", orig0.get("removedAt"));
        rec0.set("modNote", orig0.get("modNote"));
        let self = false;
        try {
          self = !!(e.auth && rec0.getString("authorId") === String(e.auth.id));
        } catch (errSelf) { self = false; }
        const canRepublish =
          self &&
          orig0.getString("status") === "draft" &&
          rec0.getString("status") === "pending";
        if (!canRepublish) rec0.set("status", orig0.get("status"));
      }
    }
  } catch (err) {
    /* R-02 复审：特权字段回滚失败不得放行。 */
    console.log("[moderation] posts update 特权回滚异常，拒绝: " + err);
    throw new ApiError(503, "暂时无法校验帖子权限，请稍后重试");
  }
  let hitWord = "";
  try {
    const rec = e.record;
    const colName = e.collection ? String(e.collection.name) : "";
    let text = "";
    if (rec && colName === "posts" && !(admin && rec.getString("status") === "removed")) {
      text = (rec.getString("title") || "") + "\n" + (rec.getString("excerpt") || "");
      const tags = rec.get("tags");
      text += "\n" + (Array.isArray(tags) ? tags.join("\n") : rec.getString("tags"));
    } else if (rec && colName === "comments") {
      text = rec.getString("text") || "";
    }
    if (text) {
      hitWord = require(__hooks + "/_wordFilter.js").match(e.app, text);
    }
  } catch (err) {
    throw new ApiError(503, "暂时无法审核，请稍后重试");
  }
  if (hitWord) {
    throw new BadRequestError("内容包含违规词「" + hitWord + "」，请修改后重试", null);
  }
  if (e.collection && e.collection.name === "comments") {
    if (!e.auth || e.auth.collection().name !== "users") throw new BadRequestError("请登录后编辑评论");
    const rec = e.record;
    const original = rec.original();
    for (const field of ["authorId", "legacyId", "postId", "targetType", "postRecord", "partRecord", "kitRecord", "ownedRecord", "parentId", "replyToHandle", "authorName", "authorHandle", "time"]) {
      if (rec.getString(field) !== original.getString(field)) throw new BadRequestError("评论归属和作者信息不可修改");
    }
    if (original.getString("authorId") !== e.auth.id) throw new BadRequestError("只能编辑自己的评论");
    rec.set("authorAvatar", e.auth.publicExport().avatarStyle || null);
    const kind = original.getString("targetType") || "post";
    if ((kind === "owned" || kind === "kit") && typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1")
      require(__hooks + "/_sharedOwned.js").check(e.app,original);
    let target;
    try {
      if (kind !== "post" && kind !== "mod_part" && kind !== "kit" && kind !== "owned") throw new Error("未知评论类型");
      target = kind === "post"
        ? e.app.findRecordById("posts", original.getString("postRecord"))
        : kind === "owned" ? e.app.findRecordById("owned_models", original.getString("ownedRecord"))
        : kind === "kit" ? e.app.findRecordById("kits", original.getString("kitRecord"))
        : e.app.findRecordById("mod_parts", original.getString("partRecord"));
    } catch (err) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
    if (kind === "owned" && (!target.getBool("isPublic") || target.getString("reviewKey") || target.getBool("commentsClosed") || !e.app.canAccessRecord(target, e.requestInfo(), target.collection().viewRule))) throw new BadRequestError("藏品不可见或已关闭留言");
    if (kind !== "kit" && kind !== "owned" && target.getString("status") !== "published" &&
        target.getString("authorId") !== e.auth.id && !e.auth.getBool("isAdmin")) {
      throw new BadRequestError("评论目标不存在或不可见");
    }
  }
  /* R-11：改帖换图同样计入配额（旧实现只在 create 检查，先建无图帖再 PATCH 加图可绕过）。 */
  // 必须在作者状态回滚后判断，防止伪造 draft 编辑已公开的帖子。
  if (e.collection.name === "comments" || !["draft", "removed"].includes(e.record.getString("status")))
    require(__hooks + "/_phoneGate.js").check(e.auth);
  // 只从当前上传批次取服务端最终文件名。与照片一起落库，防止封面二次 PATCH 令机审重复预扣。
  if (e.collection.name === "posts") {
    const index = e.requestInfo().query?.postCoverIndex;
    if (index != null) {
      const files = e.record.getUnsavedFiles("photo");
      if (!/^[0-8]$/.test(index) || !files[Number(index)]?.name)
        throw new BadRequestError("封面照片已变更，请重新选择");
      const covers = JSON.parse(e.record.getString("covers") || "[]");
      if (Array.isArray(covers) && covers[0] && typeof covers[0] === "object") {
        covers[0].photo = files[Number(index)].name;
        e.record.set("covers", covers);
      }
    }
  }
  if (e.auth && !e.auth.isSuperuser() && e.collection.name === "posts") require(__hooks + "/_copyright.js").guard(e, true, false);
  require(__hooks + "/_patrol.js").content(e, true);
  const pairedPost = typeof $os !== "undefined" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" &&
    $os.getenv("LEMO_EDITION") === "legacy" && e.collection.name === "posts";
  if (pairedPost) require(__hooks + "/_siteCatalog.js").post(e,true);
  const kit = pairedPost && e.record.getString("kitId") !== e.record.original().getString("kitId") && e.record.getString("kitId");
  require(__hooks + "/_mediaquota.js").commit(e, "update", kit ?
    () => require(__hooks + "/_sharedAccount.js").withKit(e,kit) : undefined);
  require(__hooks + "/_ipRegion.js").remember(e);
}

module.exports = { review };
