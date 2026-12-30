// 仅返回待公开字段，不回传真实账号资料、私信、私人备注或展柜原始 payload。
const fields = {
  users: [],
  comments: ["targetType", "postId", "parentId", "replyToHandle", "text"],
  collection_sets: ["title", "subtitle", "cover", "blocks"],
  owned_albums: ["title", "model"],
  owned_models: ["modelName", "brand", "productLine", "craftNote", "cover", "marketPartIds", "kitId"],
  virtual_collectibles: ["modelName", "modelId", "mode", "cover", "achievementIds"],
  shops: ["label", "platform", "url"],
  cabinet_stages: ["items"],
  cabinet_journals: ["showcase"],
  owned_model_parts: ["ownedModelId", "modPartId", "note", "siteRef"],
  mod_part_kits: ["partId", "kitId"],
};
function describe(kind, r) {
  const data = kind === "users" ? JSON.parse(r.getString("profileProposal") || "{}") : {};
  for (const k of fields[kind]) data[k] = r.getString(k);
  const files =
    kind === "users"
      ? ["pending_avatar", "pending_cover"].map((k) => r.getString(k)).filter(Boolean)
      : r.getStringSlice("photo");
  return {
    kind,
    id: r.id,
    updated: r.getString("reviewKey"),
    data,
    files,
    cloud: r.getString("cloudPhotos"),
  };
}
function queueSql() {
  return Object.keys(fields)
    .map(
      (k) =>
        "SELECT '" +
        k +
        "' kind,id,substr(reviewKey,instr(reviewKey,'_')+1) stamp FROM " +
        k +
        " WHERE (reviewKey GLOB 'wait_*' OR reviewKey GLOB 'new_*')" +
        (k === "owned_albums" ? " AND model IN (SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey='')" : "") +
        (k === "owned_model_parts" ? " AND ownedModelId IN (SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey='')" : "") +
        (k === "comments" ? " AND (targetType!='owned' OR ownedRecord IN (SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey=''))" : "") +
        (k === "mod_part_kits"
          ? " AND EXISTS(SELECT 1 FROM mod_parts p WHERE p.id=mod_part_kits.partId AND p.status='published')"
          : ""),
    )
    .join(" UNION ALL ");
}
function list(app, cursor) {
  const rows = arrayOf(new DynamicModel({ kind: "", id: "", stamp: "" }));
  const sql = queueSql();
  app
    .db()
    .newQuery("SELECT * FROM (" + sql + ") WHERE stamp>{:cursor} ORDER BY stamp LIMIT 6")
    .bind({ cursor: typeof cursor === "string" ? cursor : "" })
    .all(rows);
  const items = Array.from(rows)
    .slice(0, 5)
    .map((x) => describe(x.kind, app.findRecordById(x.kind, x.id)))
    .filter((item) => /^(wait|new)_/.test(item.updated));
  return { items, cursor: rows.length > 5 ? rows[4].stamp : "" };
}
function owner(tx, kind, r) {
  if (kind === "users") return r.id;
  if (kind === "owned_model_parts")
    return tx.findRecordById("owned_models", r.getString("ownedModelId")).getString("ownerId");
  if (kind === "mod_part_kits")
    return tx.findRecordById("mod_parts", r.getString("partId")).getString("authorId");
  return r.getString(kind === "comments" ? "authorId" : kind.startsWith("cabinet_") ? "owner" : "ownerId");
}
function applyProfile(tx, r, data, approve) {
  for (const k of ["name", "bio", "gender", "region", "avatarStyle"])
    if (approve && Object.prototype.hasOwnProperty.call(data, k)) r.set(k, data[k]);
  for (const k of ["avatar", "cover"]) {
    const file = r.getString("pending_" + k);
    if (approve && file) {
      const fs = tx.newFilesystem();
      try {
        const reader = fs.getReader(r.baseFilesPath() + "/" + file);
        try {
          r.set(k, $filesystem.fileFromBytes(toBytes(reader), file));
        } finally {
          reader.close();
        }
      } finally {
        fs.close();
      }
    } else if (approve && data[k] === "") r.set(k, "");
    r.set("pending_" + k, "");
  }
  r.set("profileProposal", "");
}
function decide(tx, b, actor, note) {
  const kind = b.kind;
  if (
    !Object.prototype.hasOwnProperty.call(fields, kind) ||
    typeof b.id !== "string" ||
    typeof b.updated !== "string" ||
    !/^(wait|new)_/.test(b.updated)
  )
    throw new BadRequestError();
  const r = tx.findRecordById(kind, b.id);
  if (kind === "owned_albums" || kind === "owned_model_parts" || (kind === "comments" && r.getString("targetType") === "owned")) {
    const parent = tx.findRecordById("owned_models", r.getString(kind === "owned_albums" ? "model" : kind === "comments" ? "ownedRecord" : "ownedModelId"));
    if (!parent.getBool("isPublic") || parent.getString("reviewKey")) throw new ApiError(409, "展示范围已变化");
  }
  if (r.getString("reviewKey") !== b.updated) throw new ApiError(409, "稿件已变更，请刷新");
  const api = require(__hooks + "/_patrol.js"),
    approve = b.action === "approve",
    entry = describe(kind, r);
  if (approve) {
    require(__hooks + "/_edition.js").guardPublish(kind, r);
    api.guard(tx, "reaction");
    if (
      kind === "mod_part_kits" &&
      tx.findRecordById("mod_parts", r.getString("partId")).getString("status") !== "published"
    )
      throw new BadRequestError("请先复核改件");
    if (!b.checked || (entry.cloud && !b.attachmentChecked)) throw new BadRequestError("请核验全部内容");
    const u = tx.findRecordById("users", owner(tx, kind, r));
    require(__hooks+"/_phoneGate.js").checkAuthor(tx,u);
    if (
      u.getBool("isBanned") &&
      (!u.getString("bannedUntil") ||
        u.getString("bannedUntil") >= new Date().toISOString().replace("T", " "))
    )
      throw new ForbiddenError("作者已封禁");
    if (kind === "comments") {
      require(__hooks + "/_sharedOwned.js").check(tx,r);
      const target = r.getString("targetType");
      const col =
        target === "owned"
          ? "owned_models"
          : target === "kit"
            ? "kits"
            : target === "mod_part"
              ? "mod_parts"
              : "posts";
      const parent = tx.findRecordById(
        col,
        r.getString(
          { owned: "ownedRecord", kit: "kitRecord", mod_part: "partRecord" }[target] || "postRecord",
        ),
      );
      if (
        parent.getString("reviewKey") ||
        (target === "owned" && (!parent.getBool("isPublic") || parent.getBool("commentsClosed"))) ||
        (["posts", "mod_parts"].includes(col) && parent.getString("status") !== "published")
      )
        throw new BadRequestError("评论目标不可见");
      if (
        r.getString("parentId") &&
        !tx.findRecordsByFilter(
          "comments",
          "legacyId={:parent} && postId={:post} && reviewKey='' && parentId=''",
          "",
          1,
          0,
          { parent: r.getString("parentId"), post: r.getString("postId") },
        ).length
      )
        throw new BadRequestError("父评论不可见");
    }
    if (
      ["comments", "users", "shops", "owned_albums", "collection_sets"].includes(kind) &&
      require(__hooks + "/_wordFilter.js").match(
        tx,
        Object.values(entry.data).filter((x) => typeof x === "string"),
      )
    )
      throw new BadRequestError("包含违规词，请退回");
  }
  if (kind === "users") applyProfile(tx, r, entry.data, approve);
  if (kind === "owned_albums") r.set("revision", r.getInt("revision") + 1);
  if (kind === "shops" && approve) r.set("needsReview", false);
  r.set(
    "reviewKey",
    approve || kind === "users" ? "" : b.updated.startsWith("new_") ? "deniedNew_" : "denied_",
  );
  tx.save(r);
  api.log(tx, actor, b.action, kind + "/" + r.id, note, {
    version: b.updated,
    images: entry.files.length,
    attachment: !!entry.cloud,
  });
}
module.exports = { list, decide, queueSql, owner };
