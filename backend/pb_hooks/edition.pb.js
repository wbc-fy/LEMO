/// <reference path="../pb_data/types.d.ts" />

// 展品关系仅保存外键。读评论及互动时重新检查工具端公开范围和授权。
if ($os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy") {
  onRecordsListRequest(e => require(__hooks + "/_sharedOwned.js").guard(e), "comments", "comment_reactions");
  onRecordViewRequest(e => require(__hooks + "/_sharedOwned.js").guard(e), "comments", "comment_reactions");
}

// 停用私信后仍允许隐藏旧记录、举报和经审计的举报上下文查询。
onRecordsListRequest((e) => {
  require(__hooks + "/_edition.js").guardMessages();
  e.next();
}, "private_messages");

onRecordViewRequest((e) => {
  require(__hooks + "/_edition.js").guardMessages();
  e.next();
}, "private_messages");

// PB 客户端会将多个主题一起提交。只移除私信，保留通知和账号状态订阅。
onRealtimeSubscribeRequest((e) => {
  if (require(__hooks + "/_edition.js").domestic()) {
    const id = e.app.findCollectionByNameOrId("private_messages").id;
    const hidden = new Set(["private_messages", id]);
    if (require(__hooks + "/_edition.js").toolsOnly()) {
      for (const name of ["posts","comments","comment_reactions","follows"]) {
        hidden.add(name);
        hidden.add(e.app.findCollectionByNameOrId(name).id);
      }
    }
    e.subscriptions = e.subscriptions.filter(topic => {
      const collection = topic.split(/[/?]/, 1)[0];
      return !hidden.has(collection);
    });
  }
  e.next();
});

// 保留旧记录的撤销和删除。管理员沿用原改件工作流，上传票据也必须先通过 PB 预留。
if ($os.getenv("LEMO_EDITION") === "cn" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1") {
  // 列表在分页前限制种类，详情、展开和实时事件再按记录确认。保留原有所有者规则。
  routerUse(e => {
    const url = e.request.url;
    const match = /^\/api\/collections\/([^/]+)\/records\/?$/.exec(url.path);
    if (match && e.request.method === "GET" && !e.auth?.isSuperuser() &&
        (match[1] === "notifications" || match[1] === e.app.findCollectionByNameOrId("notifications").id)) {
      const query = url.query();
      const filter = query.get("filter");
      query.set("filter", (filter ? "(" + filter + ") && " : "") + 'kind="system"');
      url.rawQuery = query.encode();
    }
    e.next();
  });
  onRecordEnrich(e => {
    if (!e.requestInfo?.auth?.isSuperuser() && e.record.getString("kind") !== "system") throw new NotFoundError();
    e.next();
  }, "notifications");
  // 不能通过查询结果条数、排序或反向关系推断国内隐藏的站外编号。
  onRecordsListRequest(e => {
    if (!e.auth?.isSuperuser() && e.requestEvent.get("lemoDelegated") !== true) {
      const query = e.requestEvent.request.url.query();
      if (["filter","sort"].some(key => /\bsiteRef\b/i.test(query.get(key) || "")))
        throw new ForbiddenError("工具站不支持按站外编号查询");
    }
    e.next();
  });
  const hidden = ["posts", "comments", "comment_reactions", "follows"];
  onRecordsListRequest(e => require(__hooks + "/_edition.js").guardCommunityRead(e), ...hidden);
  onRecordViewRequest(e => require(__hooks + "/_edition.js").guardCommunityRead(e), ...hidden);
  onFileDownloadRequest(e => require(__hooks + "/_edition.js").guardCommunityRead(e), "posts");
  routerUse(e => {
    const path = e.request.url.path;
    if (["/api/lemo/author-posts", "/api/lemo/comment-engagement", "/api/lemo/posts/view", "/api/lemo/my-follows"].includes(path)
        && e.request.method !== "OPTIONS") return require(__hooks + "/_edition.js").guardCommunityRead(e);
    e.next();
  });
  onRecordCreateRequest(e => {
    require(__hooks + "/_sitePermissions.js").guardModPart(e);
  }, "mod_parts", "upload_reservations", "mod_part_kits");
  onRecordCreateRequest(() => {
    throw new ForbiddenError("工具站未开放该操作");
  }, "comment_reactions", "follows", "mod_part_likes");
  onRecordUpdateRequest(e => {
    require(__hooks + "/_sitePermissions.js").guardModPart(e);
  }, "mod_parts", "mod_part_kits");
}
