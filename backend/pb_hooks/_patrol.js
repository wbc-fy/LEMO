// 只读服务器时钟。配置每次从当前事务读取，跨午夜，起点包含、终点不包含。
function effective(s, now) {
  if (s.mode !== "normal" || !s.night) return s.mode;
  const minute = (Math.floor(now / 60000) + 480) % 1440;
  return (s.start < s.end ? minute >= s.start && minute < s.end : minute >= s.start || minute < s.end)
    ? "night"
    : "normal";
}
function validate(s) {
  const valid = (n) => Number.isInteger(n) && n >= 0 && n < 1440;
  if (
    !s ||
    !["normal", "away", "stop"].includes(s.mode) ||
    typeof s.night !== "boolean" ||
    typeof s.media !== "boolean" ||
    !valid(s.start) ||
    !valid(s.end) ||
    s.start === s.end
  )
    throw new BadRequestError("请检查模式和夜间起止时间");
  return { mode: s.mode, night: s.night, start: s.start, end: s.end, media: s.media };
}
function config(app) {
  const rows = arrayOf(new DynamicModel({ revision: 0, settings: "" }));
  app.db().newQuery("SELECT revision,settings FROM lemo_patrol_config WHERE id=1").bind({}).all(rows);
  const settings = rows.length
    ? validate(JSON.parse(rows[0].settings))
    : { mode: "normal", night: false, start: 1380, end: 420, media: false };
  return { settings, revision: rows.length ? rows[0].revision : 0, mode: effective(settings, Date.now()) };
}
function guard(app, kind) {
  const c = config(app);
  if (c.mode === "stop") throw new ForbiddenError("社区紧急停写中，私人保存、举报和申诉仍可用");
  if (kind === "reaction") return;
  if (c.mode !== "normal" || (kind === "media" && c.settings.media))
    throw new ForbiddenError("当前为人工审核时段，此入口暂停公开写入，请稍后再试");
}
function aiMode() {
  const value = $os.getenv("LEMO_AI_REVIEW");
  return value === "relaxed" || value === "manual" ? value : "off";
}
function enqueue(r, mode, waitingForPhotos = false) {
  r.set("aiTicket", mode === "normal" && !waitingForPhotos && aiMode() === "relaxed" ? marker("ai") : "");
}
function content(e, editing, collection) {
  const r = e.record,
    col = collection || e.collection.name;
  if (col === "private_messages") return guard(e.app, "reaction");
  if (col === "comments") {
    // 新留言由 withOwned 在关系与留言一起保存前核验。编辑必须核对原目标。
    if (editing && r.getString("targetType") === "owned") require(__hooks + "/_sharedOwned.js").check(e.app,r);
    return review(e.app, r, col, editing);
  }
  const part = col === "mod_parts",
    status = r.getString("status"),
    old = editing ? r.original().getString("status") : "";
  // 改件分步保存，改稿、撤回及客户端自带的票据都不能沿用上个版本的审核。
  if (part) r.set("aiTicket", "");
  if (["draft", "removed", "hidden"].includes(status)) return;
  if (r.getString("authorId") && e.auth && e.auth.id !== r.getString("authorId"))
    require(__hooks+"/_phoneGate.js").checkAuthor(e.app,e.app.findRecordById("users",r.getString("authorId")));
  if (old === "pending" && status !== "pending") throw new ForbiddenError("请在待审队列中复核");
  const c = config(e.app);
  if (c.mode === "stop") throw new ForbiddenError("社区紧急停写中，请先保留草稿");
  if (status !== "pending" && (
    aiMode() !== "off" ||
    c.mode !== "normal" ||
    (c.settings.media &&
      (part ||
        r.getString("photo") ||
        r.getUnsavedFiles("photo").length ||
        e.requestInfo().body.hasImages === true))
  )) {
    if (old === "removed" || old === "hidden") throw new ForbiddenError("审核期间暂停直接恢复");
    r.set("status", "pending");
  }
  if (r.getString("status") !== "pending") return;
  if (part) {
    // 只在作者明确提交完整新稿时派单。后台暂停展示、待审修改等留给人工。
    if (status === "published" && (!editing || old === "draft") && e.auth?.id === r.getString("authorId") &&
        !r.getString("glbKey") && !r.getString("processedKey") && !r.getString("buyUrl"))
      enqueue(r, c.mode);
  } else if (aiMode() !== "off" || r.getString("aiTicket")) {
    enqueue(r, c.mode, e.requestInfo().body.hasImages === true);
  }
}
function log(tx, actor, action, scope, note, detail) {
  tx.db()
    .newQuery(
      "INSERT INTO lemo_patrol_log(at,actor,action,scope,note,detail) VALUES({:at},{:actor},{:action},{:scope},{:note},{:detail})",
    )
    .bind({ at: Date.now(), actor, action, scope, note, detail: JSON.stringify(detail) })
    .execute();
}
function decide(tx, b, actor, note) {
  if (!["posts", "mod_parts"].includes(b.kind) || typeof b.id !== "string" || !b.updated)
    throw new BadRequestError();
  const r = tx.findRecordById(b.kind, b.id),
    part = b.kind === "mod_parts";
  if (r.getString("status") !== "pending" || r.getString("updated") !== b.updated)
    throw new ApiError(409, "内容有更新，请重新核对");
  const files = r.getStringSlice(part ? "effectPhotos" : "photo");
  const attachment = part && !!(r.getString("glbKey") || r.getString("processedKey"));
  if (b.action === "approve") {
    require(__hooks + "/_edition.js").guardPublish(b.kind, r);
    guard(tx, "reaction");
    if (b.checked !== true || (attachment && b.attachmentChecked !== true))
      throw new BadRequestError("请先完成人工审核");
    const author = tx.findRecordById("users", r.getString("authorId"));
    require(__hooks+"/_phoneGate.js").checkAuthor(tx,author);
    if (
      author.getBool("isBanned") &&
      (!author.getString("bannedUntil") ||
        author.getString("bannedUntil") >= new Date().toISOString().replace("T", " "))
    )
      throw new ForbiddenError("作者已封禁");
    const words = require(__hooks + "/_wordFilter.js");
    if (part) words.checkPart({ app: tx, record: r });
    else if (words.match(tx, [r.getString("title"), r.getString("excerpt"), r.getString("tags")]))
      throw new BadRequestError("请退回修改违规内容");
    r.set("status", "published");
  } else {
    r.set("status", "draft");
    if (!part) r.set("modNote", note);
  }
  if (part) {
    r.set("aiTicket", "");
    r.set("rev", r.getInt("rev") + 1);
  }
  tx.save(r);
  log(tx, actor, b.action, b.kind + "/" + r.id, note, {
    version: b.updated,
    images: files.length,
    attachment,
  });
}
function manage(e) {
  if (!e.auth.getBool("isAdmin") || e.auth.getBool("isBanned")) throw new ForbiddenError();
  const b = e.requestInfo().body,
    actor = e.auth.id;
  if (["inventory","attest","trail"].includes(b.action)) return require(__hooks+"/_compliance.js").handle(e,b,actor);
  if (["duty","inspect","incident","resolveDuty","exportDuty"].includes(b.action))
    return require(__hooks + "/_duty.js").handle(e,b,actor,log,config);
  if (b.action === "queue") return require(__hooks + "/_publicReview.js").list(e.app, b.cursor);
  if (b.action) {
    const note = typeof b.note === "string" ? b.note.trim() : "";
    if (!note || note.length > 300) throw new BadRequestError("请填写 1～300 字说明");
    e.app.runInTransaction((tx) => {
      const admin = tx.findRecordById("users", actor);
      if (!admin.getBool("isAdmin") || admin.getBool("isBanned")) throw new ForbiddenError();
      const c = config(tx);
      if (b.action === "configure") {
        const settings = validate(b.settings);
        if (c.revision !== b.revision) throw new ApiError(409, "设置已变化，请刷新");
        if ((settings.mode === "stop" || c.settings.mode === "stop") && b.confirmed !== true)
          throw new BadRequestError("请确认紧急停写状态变更");
        const res = tx
          .db()
          .newQuery(
            "INSERT INTO lemo_patrol_config(id,revision,settings) VALUES(1,1,{:settings}) ON CONFLICT(id) DO UPDATE SET revision=revision+1,settings=excluded.settings WHERE revision={:revision}",
          )
          .bind({ settings: JSON.stringify(settings), revision: c.revision })
          .execute();
        if (!res.rowsAffected()) throw new ApiError(409, "设置已变化");
        log(tx, actor, b.action, "社区", note, { before: c.settings, after: settings });
      } else if (["approve", "return"].includes(b.action)) {
        if (["posts", "mod_parts"].includes(b.kind)) decide(tx, b, actor, note);
        else require(__hooks + "/_publicReview.js").decide(tx, b, actor, note);
      } else throw new BadRequestError();
    });
  }
  const items = arrayOf(
    new DynamicModel({ id: 0, at: 0, actor: "", action: "", scope: "", note: "", detail: "" }),
  );
  e.app
    .db()
    .newQuery("SELECT * FROM lemo_patrol_log WHERE id<{:cursor} ORDER BY id DESC LIMIT 11")
    .bind({ cursor: Number.isSafeInteger(b.cursor) && b.cursor > 0 ? b.cursor : Number.MAX_SAFE_INTEGER })
    .all(items);
  return Object.assign(config(e.app), {
    ai: require(__hooks + "/_green.js").summary(e.app),
    items: Array.from(items).slice(0, 10),
    more: items.length > 10,
  });
}
module.exports = { aiMode, decide, guard, content, manage, effective, review, profile, config, log };

// 不信任客户端提供的审核标记。待审/退回稿跨时段保留，只有复核事务能放行。
function marker(prefix) {
  return prefix + "_" + Date.now() + "_" + $security.randomString(16);
}
function review(app, r, kind, editing, forceMedia) {
  const old = editing ? r.original() : null;
  const key = old ? old.getString("reviewKey") : "";
  if (r.getString("reviewKey") !== key) r.set("reviewKey", key);
  if (kind === "collection_sets" && !r.getBool("isPublic")) {
    if (key) r.set("reviewKey", "");
    r.set("aiTicket", "");
    return;
  }
  if (kind === "owned_albums" && !r.getBool("published")) return;
  if (kind === "owned_albums") {
    const parent = app.findRecordById("owned_models", r.getString("model"));
    if (!parent.getBool("isPublic")) throw new BadRequestError("请先将藏品设为公开");
    require(__hooks + "/_phoneGate.js").checkAuthor(app,app.findRecordById("users", r.getString("ownerId")));
  }
  const model = kind === "owned_models" || kind === "virtual_collectibles";
  if (model && !r.getBool("isPublic")) {
    r.set("reviewKey", "");
    r.set("aiTicket", "");
    return;
  }
  if (
    model &&
    old && old.getBool("isPublic") &&
    !forceMedia &&
    !r.getUnsavedFiles?.("photo")?.length &&
    [
      "modelName",
      "brand",
      "cover",
      "craftNote",
      "productLine",
      "photo",
      "cloudPhotos",
      "marketPartIds",
      "kitId",
      "modelId",
      "mode",
      "achievementIds",
    ].every((k) => r.getString(k) === old.getString(k))
  )
    return;
  if (model) require(__hooks + "/_phoneGate.js").checkAuthor(app,app.findRecordById("users", r.getString("ownerId")));
  const c = config(app);
  const privateLink =
    kind === "mod_part_kits" &&
    app.findRecordById("mod_parts", r.getString("partId")).getString("status") === "draft";
  if (kind === "owned_model_parts") {
    const parent = app.findRecordById("owned_models",r.getString("ownedModelId"));
    if (parent.getBool("isPublic")) require(__hooks+"/_phoneGate.js").checkAuthor(app,app.findRecordById("users",parent.getString("ownerId")));
    else {
      // 随私人作品保存，公开父项后再进入队列，避免关联说明绕过审核。
      r.set("reviewKey", marker("wait"));
      return;
    }
  }
  if (kind === "shops" && r.getString("status")==="active" && r.getString("ownerId"))
    require(__hooks+"/_phoneGate.js").checkAuthor(app,app.findRecordById("users",r.getString("ownerId")));
  if (c.mode === "stop" && !model && !privateLink) throw new ForbiddenError("社区紧急停写中，请先保留草稿");
  const media =
    forceMedia ||
    kind === "owned_albums" ||
    kind === "collection_sets" ||
    (model && (r.getString("photo") || r.getString("cloudPhotos") || r.getString("cover")));
  if (aiMode() !== "off" || c.mode !== "normal" || key || (c.settings.media && media)) {
    const uncounted = kind === "comments" && (!old || key.startsWith("new_") || key.startsWith("deniedNew_"));
    r.set("reviewKey", marker(uncounted ? "new" : "wait"));
    if (
      (aiMode() !== "off" || r.getString("aiTicket")) &&
      ["comments", "owned_albums", "owned_models", "virtual_collectibles", "collection_sets"].includes(kind)
    )
      enqueue(r,c.mode);
  }
}
function profile(e, editing) {
  const r = e.record,
    old = editing ? r.original() : null;
  const key = old ? old.getString("reviewKey") : "";
  if (r.getString("reviewKey") !== key) r.set("reviewKey", key);
  const keys = ["name", "bio", "gender", "region", "avatarStyle", "avatar", "cover"];
  const changed = keys.filter(
    (k) =>
      r.getString(k) !== (old ? old.getString(k) : "") ||
      (["avatar", "cover"].includes(k) && r.getUnsavedFiles?.(k)?.length),
  );
  if (!changed.length) return;
  if (editing) {
    // 只有已逐请求核验的本人可以使用当前 e.auth 上的绑定状态。
    const shared = $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy" &&
      e.auth?.id === r.id && e.auth.getRaw("_lemoSharedBound") === true;
    require(__hooks+"/_phoneGate.js").check(shared ? e.auth : r);
  }
  const c = config(e.app);
  const media = changed.some((k) => ["avatar", "cover", "avatarStyle"].includes(k));
  if (aiMode() === "off" && !key && c.mode === "normal" && !(media && c.settings.media)) return;
  if (editing && c.mode === "stop") throw new ForbiddenError("社区紧急停写中，暂停修改公开资料");
  const data = JSON.parse((old && old.getString("profileProposal")) || "{}");
  for (const k of changed) {
    if (k === "avatar" || k === "cover") {
      const file = r.getUnsavedFiles(k)[0];
      r.set("pending_" + k, file || "");
      data[k] = file ? "待审图片" : "";
    } else data[k] = k === "avatarStyle" ? r.publicExport().avatarStyle || null : r.getString(k);
    r.set(k, old ? old.get(k) : k === "name" ? "乐模用户" : k === "avatarStyle" ? null : "");
  }
  r.set("profileProposal", JSON.stringify(data));
  r.set("reviewKey", marker("wait"));
  if (aiMode() !== "off" || r.getString("aiTicket")) enqueue(r,c.mode);
}
