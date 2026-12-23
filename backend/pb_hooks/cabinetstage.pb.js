/// <reference path="../pb_data/types.d.ts" />
// 表只允许公开读取。事务内按会话确定柜主，拒绝其他设备基于过期顺序的覆盖。
routerAdd("PUT", "/api/lemo/cabinet/stage", (e) => {
  const { ids, previous } = e.requestInfo().body || {};
  for (const list of [ids, previous]) {
    if (!Array.isArray(list) || list.length > 5 || new Set(list).size !== list.length ||
        list.some(id => typeof id !== "string" || !id || id.length > 255)) {
      throw new BadRequestError("展台最多选择五件不同藏品");
    }
  }
  const owner = e.auth.id;
  e.app.runInTransaction((tx) => {
    const user = tx.findRecordById("users", owner);
    const until = user.getString("bannedUntil");
    if (user.getBool("isBanned") && (!until || until >= new Date().toISOString().replace("T", " "))) {
      throw new ForbiddenError("账号已被封禁");
    }
    const stage = tx.findRecordsByFilter("cabinet_stages", "owner={:owner}", "", 1, 0, { owner })[0]
      || new Record(tx.findCollectionByNameOrId("cabinet_stages"));
    const current = [];
    for (const key of stage.getStringSlice("items")) {
      const item = tx.findRecordById("owned_models", key);
      if (item.getBool("isPublic") && item.getString("ownerId") === owner && (item.getStringSlice("photo").length || item.getString("cloudPhotos").length)) {
        current.push(item.getString("legacyId") || item.id);
      }
    }
    if (JSON.stringify(current) !== JSON.stringify(previous)) {
      throw new ApiError(409, "展台已在其他设备更新，请刷新");
    }
    if (ids.some(id => !current.includes(id))) {
      require(__hooks + "/_phoneGate.js").check(e.auth);

    }
    const records = ids.map(key => {
      const rows = tx.findRecordsByFilter("owned_models",
        "ownerId={:owner} && (legacyId={:key} || (legacyId='' && id={:key}))", "", 2, 0, { owner, key });
      if (rows.length !== 1 || !rows[0].getBool("isPublic") || !(rows[0].getStringSlice("photo").length || rows[0].getString("cloudPhotos").length)) {
        throw new BadRequestError("请选择本人已设为公开并已同步照片的藏品");
      }
      return rows[0].id;
    });
    stage.set("owner", owner);
    stage.set("items", records);
    if (ids.some(id => !current.includes(id))) require(__hooks + "/_patrol.js").review(tx,stage,"cabinet_stages",!!stage.id,true);
    else if (!ids.length) stage.set("reviewKey","");
    tx.save(stage);
  });
  return e.json(200, { ids });
}, $apis.requireAuth("users"));
