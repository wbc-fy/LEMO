/// <reference path="../pb_data/types.d.ts" />
// 保留既有展柜的展示状态。新增行默认仅本人，只有明确公开才走审核。
migrate((app) => {
  const owner = "(@request.auth.id != '' && ownerId = @request.auth.id)";
  const restrict = (name, gate) => {
    const c = app.findCollectionByNameOrId(name);
    for (const key of ["listRule", "viewRule"]) {
      if (c[key] !== null) c[key] = c[key] ? "(" + c[key] + ") && (" + gate + ")" : gate;
    }
    app.save(c);
  };
  for (const name of ["owned_models", "virtual_collectibles"]) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.add(new BoolField({ name: "isPublic" }));
    app.save(c);
    app.db().newQuery("UPDATE " + name + " SET isPublic=1").execute();
    restrict(name, owner + " || isPublic = true");
  }
  restrict("owned_albums", owner + " || (model.isPublic = true && model.reviewKey = '')");
  restrict("owned_model_parts", "ownedModelId.ownerId = @request.auth.id || (ownedModelId.isPublic = true && ownedModelId.reviewKey = '')");
  for (const [name, p] of [["comments", ""], ["comment_reactions", "commentRecord."]]) {
    restrict(name, p + "targetType != 'owned' || (" + p + "ownedRecord.isPublic = true && " + p + "ownedRecord.reviewKey = '')");
  }
  const interactions = app.findCollectionByNameOrId("user_interactions");
  interactions.listRule = interactions.viewRule = "kind = 'like' || " + owner;
  interactions.updateRule = null;
  app.save(interactions);
  // 旧通知保留在库中，对接收人和订阅隐藏，不改动原记录。
  if (!app.findCollectionByNameOrId("notifications").listRule?.includes("kind != 'favorite'"))
    restrict("notifications", "kind != 'favorite'");
}, (app) => {
  // 有私密数据时旧结构不能安全表达访问范围，禁止回退成公开。
  for (const name of ["owned_models", "virtual_collectibles"]) {
    if (app.findRecordsByFilter(name, "isPublic=false", "", 1, 0).length)
      throw Error("存在私人藏品，必须保留隐私迁移和文件保护钩子");
  }
  for (const name of ["owned_albums", "owned_model_parts", "comments", "comment_reactions", "owned_models", "virtual_collectibles"]) {
    const c = app.findCollectionByNameOrId(name);
    for (const key of ["listRule", "viewRule"]) {
      if (!c[key]) continue;
      const pos = c[key].lastIndexOf(") && (");
      if (pos < 0) throw Error("访问规则不匹配，停止回退");
      c[key] = c[key].slice(1, pos);
    }
    if (name === "owned_models" || name === "virtual_collectibles") c.fields.removeByName("isPublic");
    app.save(c);
  }
  // 收藏及历史通知继续保持私密。重升时避免叠加通知规则。
});
