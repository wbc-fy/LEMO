/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  "POST",
  "/api/lemo/patrol",
  (e) => {
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(__hooks + "/_patrol.js").manage(e));
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(8192),
);

onFileDownloadRequest(
  (e) => {
    const r = e.record;
    if (r && r.getString("status") !== "published") {
      e.requestEvent.response.header().set("Cache-Control", "private, no-store");
      if (
        !e.auth ||
        !(e.auth.isSuperuser() || e.auth.getBool("isAdmin") || e.auth.id === r.getString("authorId"))
      )
        throw new NotFoundError();
    }
    e.next();
  },
  "posts",
  "mod_parts",
);
cronAdd("lemo_patrol_retention", "41 3 * * *", () => {
  require(__hooks + "/_duty.js").cleanup($app,Date.now());
});

onRecordAfterUpdateSuccess((e) => {
  try {
    if (e.record.original().getString("reviewKey").startsWith("new_") && !e.record.getString("reviewKey"))
      require(__hooks + "/_approvedComment.js").publish(e);
  } finally {
    e.next();
  }
}, "comments");
onRecordCreateRequest((e) => {
  require(__hooks + "/_sitePermissions.js").guardLink(e, false);
  require(__hooks + "/_patrol.js").review(e.app, e.record, "owned_model_parts", false);
  e.next();
}, "owned_model_parts");
onRecordUpdateRequest((e) => {
  require(__hooks + "/_sitePermissions.js").guardLink(e, true);
  require(__hooks + "/_patrol.js").review(e.app, e.record, "owned_model_parts", true);
  e.next();
}, "owned_model_parts");
onFileDownloadRequest(
  (e) => {
    const r = e.record;
    if (r) {
      const user = e.collection.name === "users";
      const pending = user
        ? ["pending_avatar", "pending_cover"].includes(e.fileField?.name)
        : !!r.getString("reviewKey");
      const privateItem = !user && ["owned_models", "virtual_collectibles"].includes(e.collection.name) && !r.getBool("isPublic");
      if (privateItem && !(e.auth && (e.auth.isSuperuser() || e.auth.id === r.getString("ownerId"))))
        throw new NotFoundError();
      if (pending || privateItem) {
        e.requestEvent.response.header().set("Cache-Control", "private, no-store");
        if (
          !e.auth ||
          !(
            e.auth.isSuperuser() ||
            e.auth.getBool("isAdmin") ||
            e.auth.id === (user ? r.id : r.getString("ownerId"))
          )
        )
          throw new NotFoundError();
      }
    }
    e.next();
  },
  "users",
  "owned_models",
  "virtual_collectibles",
  "owned_albums",
);

// 已保护的图集无法走匿名缩略图，管理员只可读取待审公开图集，不提供通用文件代理。
routerAdd(
  "GET",
  "/api/lemo/patrol/album/{id}/{file}",
  (e) => {
    if (!e.auth.getBool("isAdmin") || e.auth.getBool("isBanned")) throw new ForbiddenError();
    const r = e.app.findRecordById("owned_albums", e.request.pathValue("id"));
    const parent = e.app.findRecordById("owned_models", r.getString("model"));
    if (!parent.getBool("isPublic") || parent.getString("reviewKey")) throw new NotFoundError();
    const file = e.request.pathValue("file");
    if (
      !r.getBool("published") ||
      !r.getString("reviewKey").startsWith("wait_") ||
      !r.getStringSlice("photo").includes(file)
    )
      throw new NotFoundError();
    const ext = file.split(".").pop().toLowerCase();
    const mime = { jpg: "jpeg", jpeg: "jpeg", png: "png", webp: "webp", gif: "gif", avif: "avif" }[ext];
    if (!mime) throw new NotFoundError();
    e.response.header().set("Cache-Control", "private, no-store");
    e.response.header().set("X-Content-Type-Options", "nosniff");
    const fs = e.app.newFilesystem();
    try {
      const stream = fs.getReader(r.baseFilesPath() + "/" + file);
      try {
        return e.blob(200, "image/" + mime, toBytes(stream));
      } finally {
        stream.close();
      }
    } finally {
      fs.close();
    }
  },
  $apis.requireAuth("users"),
);

// 国内端拿到的是关系行和类别，可以明确解除关联，无需请求另一端的详情。
onRecordEnrich(e => {
  const ref = e.record.getString("siteRef");
  const info = e.requestInfo;
  if (ref && !info?.auth?.isSuperuser() &&
      !(info?.auth && String(info.headers?.authorization || "").replace(/^Bearer /i, "").startsWith("lweb_"))) {
    e.record.set("siteRef", ref.startsWith("kit:") ? "kit:hidden" : "part:hidden");
  }
  e.next();
}, "owned_model_parts");

// 旧客户端会把不认识的关系当成空备注清理。只接受对该关系行的显式解除。
onRecordDeleteRequest(e => {
  if (e.record.getString("siteRef") && !e.auth?.isSuperuser() &&
      e.requestEvent.request.url.query().get("unlink") !== e.record.id)
    throw new ForbiddenError("请刷新展柜后明确解除关联");
  e.next();
}, "owned_model_parts");
