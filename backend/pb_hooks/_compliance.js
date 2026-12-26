// 固定来源和公开范围。禁止从请求接收 SQL、字段名、操作者或历史时间。
const visibleModel = "SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey=''";
const publishedParts = "SELECT id FROM mod_parts WHERE status='published'";
const scopes = {
  users: ["users", "1", "handle"],
  cabinet_stages: ["cabinet_stages", "reviewKey='' AND items NOT IN ('','[]','null')", "items"],
  cabinet_journals: ["cabinet_journals", "reviewKey='' AND showcase NOT IN ('','{}','null')", "showcase"],
  profiles: ["users", "1", "handle name bio avatar cover avatarStyle"],
  posts: ["posts", "status='published'", "title excerpt tags covers photo adLabel legacyId"],
  comments: [
    "comments",
    `reviewKey='' AND (
  (targetType='owned' AND ownedRecord IN (${visibleModel})) OR
  (targetType='mod_part' AND partRecord IN (${publishedParts})) OR
  targetType='kit' OR
  (targetType IN ('','post') AND EXISTS(SELECT 1 FROM posts p WHERE p.status='published' AND p.legacyId=r.postId)))`,
    "text postId targetType parentId",
  ],
  mod_parts: ["mod_parts", "status='published'", "title intro fitText buyLabel buyUrl effectPhotos rev"],
  owned_models: [
    "owned_models",
    "isPublic=1 AND reviewKey=''",
    "modelName brand productLine craftNote cover photo cloudPhotos",
  ],
  virtual_collectibles: [
    "virtual_collectibles",
    "isPublic=1 AND reviewKey=''",
    "modelName modelId mode cover achievementIds",
  ],
  collection_sets: ["collection_sets", "isPublic=1 AND reviewKey=''", "title subtitle cover blocks"],
  owned_albums: [
    "owned_albums",
    "published=1 AND reviewKey='' AND model IN (" + visibleModel + ")",
    "title model photo revision",
  ],
  shops: ["shops", "status='active' AND reviewKey=''", "label platform url"],
  owned_model_parts: [
    "owned_model_parts",
    "reviewKey='' AND ownedModelId IN (" + visibleModel + ")",
    "ownedModelId modPartId note",
  ],
  mod_part_kits: ["mod_part_kits", "reviewKey='' AND partId IN (" + publishedParts + ")", "partId kitId"],
  removed_posts: ["posts", "status='removed'", "legacyId removedAt"],
  hidden_parts: ["mod_parts", "status='hidden'", "status rev"],
  reports: ["reports", "status IN ('resolved','rejected')", "status targetKind targetId resolvedAt"],
  user_sanctions: ["user_sanctions", "1", "active until userId"],
};
function rows(tx, sql, params, model) {
  const result = arrayOf(new DynamicModel(model));
  tx.db().newQuery(sql).bind(params).all(result);
  return Array.from(result);
}
function history(tx, kind, id, limit) {
  return rows(
    tx,
    "SELECT id,actor,at,note,detail FROM lemo_patrol_log WHERE action='attest' AND scope={:scope} ORDER BY id DESC LIMIT " +
      limit,
    { scope: kind + "/" + id },
    { id: 0, at: 0, actor: "", detail: "", note: "" },
  ).map((x) => ({ id: x.id, at: x.at, actor: x.actor, note: x.note, ...JSON.parse(x.detail) }));
}
function flags(tx, id) {
  const u = rows(
    tx,
    "SELECT id, handle, CASE WHEN smsReceipt GLOB 'v1.*' AND length(smsReceipt) BETWEEN 63 AND 243 AND substr(smsReceipt,4) NOT GLOB '*[^a-zA-Z0-9_-]*' THEN 1 ELSE 0 END bound,youthBand band,isBanned banned FROM users WHERE id={:id}",
    { id },
    { id: "", handle: "", bound: 0, band: "", banned: 0 },
  )[0];
  return {
    owner: id,
    handle: u?.handle || "",
    bound: !!u?.bound,
    age: !u ? "账号缺失" : !u.band ? "未申报" : u.band === "adult" ? "成年" : "受保护",
    banned: !!u?.banned,
  };
}
function describe(tx, kind, id) {
  const [table, , fields] = scopes[kind],
    r = tx.findRecordById(table, id);
  const values = fields.split(" ").map((key) => r.getString(key));
  const meta = {};
  if (kind === "removed_posts") {
    meta.gaps = [
      !r.getString("removedAt") && "缺移除时间",
      !r.getString("modNote").trim() && "缺处置依据",
    ].filter(Boolean);
  } else if (kind === "hidden_parts") {
    meta.gaps = ["需对照原始处置流水核实隐藏原因"];
  } else if (kind === "reports") {
    const count = rows(
      tx,
      "SELECT count(*) n FROM report_audit WHERE reportId={:id} AND action={:outcome}",
      { id, outcome: r.getString("status") },
      { n: 0 },
    )[0].n;
    meta.gaps = [
      !r.getString("resolvedAt") && "缺办结时间",
      !r.getString("handlerId") && "缺处理人",
      !count && "缺处置流水",
    ].filter(Boolean);
    meta.outcome = r.getString("status");
  } else if (kind === "user_sanctions") {
    meta.gaps = [
      !r.getString("createdBy") && "缺处理人",
      (!r.getString("reason") || /^(数据库触发器|迁移回填)/.test(r.getString("reason"))) && "缺具体依据",
    ].filter(Boolean);
    meta.outcome = r.getBool("active") ? "active" : "inactive";
  } else {
    const owner =
      table === "users"
        ? id
        : ["posts", "mod_parts"].includes(kind)
          ? r.getString("authorId")
          : require(__hooks + "/_publicReview.js").owner(tx, kind, r);
    Object.assign(meta, flags(tx, owner));
    if (kind === "users") {
      const counts = rows(
        tx,
        "SELECT (SELECT count(*) FROM posts WHERE status='published' AND authorId={:id}) posts,(SELECT count(*) FROM comments r WHERE (" +
          scopes.comments[1] +
          ") AND authorId={:id}) comments,(SELECT count(*) FROM mod_parts WHERE status='published' AND authorId={:id}) parts",
        { id },
        { posts: 0, comments: 0, parts: 0 },
      )[0];
      meta.posts = counts.posts;
      meta.comments = counts.comments;
      meta.parts = counts.parts;
      require(__hooks + "/_accountControls.js").summary(tx, r, meta);
    }
  }
  const version = $security.sha256(JSON.stringify([kind, id, r.getString("updated"), values, meta]));
  const latest = history(tx, kind, id, 1)[0];
  const preview = fields
    .split(" ")
    .map((k, i) =>
      [
        "items",
        "showcase",
        "avatar",
        "cover",
        "photo",
        "cloudPhotos",
        "avatarStyle",
        "effectPhotos",
        "covers",
        "blocks",
      ].includes(k)
        ? ""
        : values[i],
    )
    .filter(Boolean)
    .join(" · ");
  return {
    id,
    ...meta,
    version,
    revision: latest?.id || 0,
    latest,
    changed: !!latest && latest.version !== version,
    preview: preview.slice(0, 500).replace(/[\uD800-\uDBFF]$/, ""),
    truncated: preview.length > 500,
    created: r.getString("created"),
    link:
      kind === "posts"
        ? r.getString("legacyId")
        : kind === "comments" && ["", "post"].includes(r.getString("targetType"))
          ? r.getString("postId")
          : "",
    media:
      kind.startsWith("cabinet_") ||
      !!(
        r.getString("photo") ||
        r.getString("cloudPhotos") ||
        r.getString("effectPhotos") ||
        r.getString("glbKey") ||
        r.getString("avatar") ||
        r.getString("cover") ||
        r.getString("covers") ||
        r.getString("blocks")
      ),
  };
}
function inventory(tx, b) {
  const [table, where] = scopes[b.kind];
  const from = " FROM " + table + " r WHERE (" + where + ")";
  const filter = b.filter || "all";
  if (typeof filter !== "string") throw new BadRequestError();
  const userFilters = {
    unclassified: " AND accountClass IN ('','unknown')",
    disabled: " AND servicePaused=1",
    sample: " AND accountClass='sample'",
    test: " AND accountClass='test'",
    official: " AND accountClass='official'",
    member: " AND accountClass='member'",
    unbound:
      " AND (smsReceipt NOT GLOB 'v1.*' OR substr(smsReceipt,4) GLOB '*[^a-zA-Z0-9_-]*' OR length(smsReceipt) NOT BETWEEN 63 AND 243)",
    unknown: " AND youthBand IN ('','pending')",
    legacy: " AND EXISTS(SELECT 1 FROM posts WHERE authorId=r.id AND status='published')",
  };
  let extra = "";
  if (filter === "open")
    extra =
      " AND NOT EXISTS(SELECT 1 FROM lemo_patrol_log l WHERE l.action='attest' AND l.scope={:kind}||'/'||r.id)";
  else if (filter === "examplePosts" && b.kind === "posts")
    extra = " AND EXISTS(SELECT 1 FROM users u WHERE u.id=r.authorId AND u.platformSample=1)";
  else if (filter === "unreviewedExamples" && b.kind === "posts")
    extra =
      " AND EXISTS(SELECT 1 FROM users u WHERE u.id=r.authorId AND u.platformSample=1) AND NOT EXISTS(SELECT 1 FROM lemo_patrol_log l WHERE l.action='attest' AND l.scope='posts/'||r.id)";
  else if (filter === "followup")
    extra =
      " AND (SELECT json_extract(l.detail,'$.decision') FROM lemo_patrol_log l WHERE l.action='attest' AND l.scope={:kind}||'/'||r.id ORDER BY id DESC LIMIT 1) IN ('missing','followup','unknown')";
  else if (filter === "gaps" && b.kind === "removed_posts") extra = " AND (removedAt='' OR trim(modNote)='')";
  else if (filter === "gaps" && b.kind === "reports")
    extra =
      " AND (resolvedAt='' OR handlerId='' OR NOT EXISTS(SELECT 1 FROM report_audit a WHERE a.reportId=r.id AND a.action=r.status))";
  else if (filter === "gaps" && b.kind === "user_sanctions")
    extra = " AND (createdBy='' OR reason='' OR reason LIKE '数据库触发器%' OR reason LIKE '迁移回填%')";
  else if (filter !== "all") {
    if (b.kind !== "users" || !Object.prototype.hasOwnProperty.call(userFilters, filter))
      throw new BadRequestError();
    extra = userFilters[filter];
  }
  const cursor = b.cursor || "";
  if (typeof cursor !== "string" || cursor.length > 64) throw new BadRequestError();
  const args = ["open", "followup"].includes(filter) ? { kind: b.kind } : {};
  const count = rows(tx, "SELECT count(*) n" + from + extra, args, { n: 0 })[0].n;
  const ids = rows(
    tx,
    "SELECT r.id" + from + extra + " AND r.id>{:cursor} ORDER BY r.id LIMIT 11",
    { ...args, cursor },
    { id: "" },
  );
  const out = {
    count,
    items: ids.slice(0, 10).map((x) => describe(tx, b.kind, x.id)),
    cursor: ids.length > 10 ? ids[9].id : "",
  };
  if (b.kind === "users")
    out.stats = rows(
      tx,
      "SELECT count(*) total,count(CASE WHEN youthBand IN ('','pending') THEN 1 END) unknown,count(CASE WHEN smsReceipt GLOB 'v1.*' AND length(smsReceipt) BETWEEN 63 AND 243 AND substr(smsReceipt,4) NOT GLOB '*[^a-zA-Z0-9_-]*' THEN 1 END) bound,count(CASE WHEN isAdmin=1 THEN 1 END) admins FROM users",
      {},
      { total: 0, unknown: 0, bound: 0, admins: 0 },
    )[0];
  if (b.kind === "users") out.groups = require(__hooks + "/_accountControls.js").stats(tx);
  return out;
}
function handle(e, b, actor) {
  if (
    b.accountId !== actor ||
    typeof b.kind !== "string" ||
    !Object.prototype.hasOwnProperty.call(scopes, b.kind)
  )
    throw new ForbiddenError();
  const kind = b.kind;
  if (["inventory", "trail"].includes(b.action)) {
    require(__hooks + "/_ratecounters.js").enforce(e, [
      {
        bucket: "inventory:" + actor,
        windowSeconds: 60,
        limitEnv: "LEMO_INVENTORY_LIMIT",
        fallback: 120,
        message: "请稍后查询",
      },
    ]);
  }
  if (b.action === "inventory") {
    let out;
    e.app.runInTransaction((tx) => {
      out = inventory(tx, b);
    });
    return out;
  }
  if (typeof b.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.id)) throw new BadRequestError();
  if (b.action === "trail") return { events: history(e.app, kind, b.id, 50) };
  require(__hooks + "/_ratecounters.js").enforce(e, [
    {
      bucket: "compliance:" + actor,
      windowSeconds: 300,
      limitEnv: "LEMO_COMPLIANCE_LIMIT",
      fallback: 30,
      message: "请稍后再试",
    },
  ]);
  const note = typeof b.note === "string" ? b.note.trim() : "";
  const decisions =
    kind === "users"
      ? ["member", "official", "sample", "test", "unknown", "disable", "resume"]
      : ["reports", "user_sanctions", "removed_posts", "hidden_parts"].includes(kind)
        ? ["verified", "missing", "followup"]
        : ["checked", "followup", ...(["posts", "mod_parts", "comments"].includes(kind) ? ["hold"] : [])];
  if (
    b.confirmed !== true ||
    !decisions.includes(b.decision) ||
    note.length < 4 ||
    note.length > 300 ||
    /1[3-9]\d{9}|@|https?:|[\r\n]/i.test(note)
  )
    throw new BadRequestError("请本人核对并填写不含个人信息的简要依据");
  if (
    typeof b.password !== "string" ||
    !b.password ||
    b.password.length > 256 ||
    !e.auth.validatePassword(b.password)
  )
    throw new ForbiddenError("请核验本人密码");
  e.app.runInTransaction((tx) => {
    const me = tx.findRecordById("users", actor);
    if (
      !me.getBool("isAdmin") ||
      me.getBool("isBanned") ||
      me.getString("updated") !== e.auth.getString("updated")
    )
      throw new ForbiddenError();
    const [table, where] = scopes[kind];
    if (
      !rows(
        tx,
        "SELECT r.id FROM " + table + " r WHERE (" + where + ") AND r.id={:id}",
        { id: b.id },
        { id: "" },
      ).length
    )
      throw new ApiError(409, "记录已变化");
    const item = describe(tx, kind, b.id);
    if (item.version !== b.version || item.revision !== b.revision)
      throw new ApiError(409, "请重新核对最新记录");
    const audit = {};
    if (kind === "users") {
      require(__hooks + "/_accountControls.js").apply(tx, b, item, actor);
      audit.before = item.category;
      audit.wasPaused = item.paused;
      audit.reviewedVersion = item.version;
      item.version = describe(tx, kind, b.id).version;
    }
    if (b.decision === "hold") {
      if (b.pause !== true) throw new BadRequestError("请另行确认暂停展示");
      const r = tx.findRecordById(kind, b.id);
      if (kind === "comments") r.set("reviewKey", "wait_" + Date.now() + "_" + $security.randomString(16));
      else r.set("status", "pending");
      if (kind !== "mod_parts") r.set("aiTicket", "");
      else r.set("rev", r.getInt("rev") + 1);
      tx.save(r);
    }
    require(__hooks + "/_patrol.js").log(tx, actor, "attest", kind + "/" + b.id, note, {
      confirmed: true,
      version: item.version,
      decision: b.decision,
      gaps: item.gaps || [],
      previous: item.revision,
      ...audit,
    });
  });
  return { saved: true };
}
module.exports = { handle };
