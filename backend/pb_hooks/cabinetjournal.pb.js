/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  "GET",
  "/api/lemo/cabinet/journal",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    const owner = e.auth.id;
    const row = e.app.findRecordsByFilter("cabinet_journals", "owner={:owner}", "", 1, 0, { owner })[0];
    const version = row ? row.getInt("version") : 0;
    if ((e.requestInfo().query || {}).known === String(version)) return e.json(200, { owner, version });
    return e.json(200, {
      owner,
      version,
      payload: row ? row.getString("payload") : "",
    });
  },
  $apis.requireAuth("users"),
);

routerAdd(
  "PUT",
  "/api/lemo/cabinet/journal",
  (e) => {
    e.response.header().set("Cache-Control", "private, no-store");
    const owner = e.auth.id;
    const body = e.requestInfo().body || {};
    if (body.owner !== owner) throw new ForbiddenError("账号已变更，请刷新");
    const { version, payload } = body;
    if (
      !Number.isSafeInteger(version) ||
      version < 0 ||
      typeof payload !== "string" ||
      payload.length > 25165824
    )
      throw new BadRequestError("展柜档案或版本无效");
    const project = require(__hooks + "/_cabinetjournal.js");
    let showcase;
    try {
      showcase = JSON.stringify(project.publicFields(JSON.parse(payload)));
    } catch {
      throw new BadRequestError("展柜资料格式无效");
    }
    e.app.runInTransaction((tx) => {
      const user = tx.findRecordById("users", owner);
      const until = user.getString("bannedUntil");
      if (user.getBool("isBanned") && (!until || until >= new Date().toISOString().replace("T", " ")))
        throw new ForbiddenError("账号已被封禁");
      const row =
        tx.findRecordsByFilter("cabinet_journals", "owner={:owner}", "", 1, 0, { owner })[0] ||
        new Record(tx.findCollectionByNameOrId("cabinet_journals"));
      if (row.getInt("version") !== version) throw new ApiError(409, "其他设备已更新展柜");
      // 仅将可展示的投影送入审核。私人标签、故事和制作进度仍完整保存在本人的 payload。
      const projected = project.visible(tx, owner, JSON.parse(showcase));
      delete projected.ownedKits;
      showcase = JSON.stringify(projected);
      const previous = row.getString("showcase");
      const changed = project.changedText(previous ? JSON.parse(previous) : {}, JSON.parse(showcase));
      if (changed.length) {

        let hit;
        try {
          hit = require(__hooks + "/_wordFilter.js").match(tx, changed);
        } catch {
          throw new ApiError(503, "暂时无法审核，请稍后重试");
        }
        if (hit) throw new BadRequestError("展柜公开内容包含违规词，请修改后重试");
      }
      const gate = require(__hooks + "/_phoneGate.js");
      const publishing = gate.publishing(previous ? JSON.parse(previous) : {}, JSON.parse(showcase));
      if (publishing) gate.check(e.auth);
      row.set("owner", owner);
      row.set("version", version + 1);
      row.set("payload", payload);
      row.set("showcase", showcase);
      if (changed.length || publishing) {
        require(__hooks+"/_patrol.js").review(tx,row,"cabinet_journals",!!row.id,showcase.includes("data:image/"));
      }
      tx.save(row);
    });
    return e.json(200, { owner, version: version + 1 });
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(26 * 1024 * 1024),
);

// 无论会话是否属于柜主，都只能从公开副本读取；禁止通过 query/expand 指定返回字段。
routerAdd("GET", "/api/lemo/cabinet/showcase", (e) => {
  e.response.header().set("Cache-Control", "private, no-store");
  const owner = (e.requestInfo().query || {}).owner;
  if (typeof owner !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(owner))
    throw new BadRequestError("柜主无效");
  const row = e.app.findRecordsByFilter("cabinet_journals", "owner={:owner}", "", 1, 0, { owner })[0];
  if (!row || row.getString("reviewKey")) return e.json(200, { owner, view: null });
  const view = JSON.parse(row.getString("showcase"));
  const api = require(__hooks + "/_cabinetjournal.js");
  return e.json(200, { owner, view: api.visible(e.app, owner, view) });
});
