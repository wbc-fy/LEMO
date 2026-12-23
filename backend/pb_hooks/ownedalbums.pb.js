/// <reference path="../pb_data/types.d.ts" />
onRecordCreateRequest((e) => {
  if (!e.record.getUploadedFiles("photo").length) throw new BadRequestError("请至少选择一张照片");
  const title = e.record.getString("title").trim();
  if (!title || title.length > 40) throw new BadRequestError("请填写 1～40 字的图集名称");
  if (e.record.getBool("published") && require(__hooks + "/_wordFilter.js").match(e.app, [title]))
    throw new BadRequestError("请修改公开图集名称");
  if (e.record.getBool("published")) require(__hooks + "/_patrol.js").guard(e.app, "media");
  e.record.set("title", title);
  e.record.set("lead", "");
  require(__hooks + "/_mediaquota.js").commit(e, "create");
}, "owned_albums");

// 追加只接受新文件。排序和单删只能使用原图集内已有的文件名。
onRecordUpdateRequest(e => {
  const old = e.record.original();
  const photos = old.getStringSlice("photo");
  const files = e.record.getUploadedFiles("photo");
  for (const field of ["ownerId", "model", "title", "published", "lead"]) {
    if (e.record.getString(field) !== old.getString(field)) throw new BadRequestError("不能修改图集信息");
  }
  const { basePhotos, photoOrder } = e.requestInfo().body;
  if (Array.isArray(photoOrder)) {
    if (!Array.isArray(basePhotos) || basePhotos.length !== photos.length ||
        photos.some((name,i) => name !== basePhotos[i])) throw new BadRequestError("图集已更新，请刷新");
    if (files.length || photoOrder.length < photos.length - 1 || photoOrder.length > photos.length ||
        photoOrder.some((name,i) => !photos.includes(name) || photoOrder.indexOf(name) !== i))
      throw new BadRequestError("照片顺序无效");
    const lead = old.getString("lead");
    if (lead !== "all") {
      // 保留原先的精选次序，只更新图集内的位置。
      const ranks = lead.split(",");
      const next = photoOrder.map((name,i) => {
        const before = photos.indexOf(name);
        const pair = ranks.find(r => r.startsWith(before + ":"));
        return pair ? i + ":" + pair.split(":")[1] + "," : "";
      }).join("");
      e.record.set("lead", next);
    }
    e.record.set("photo", photoOrder);
  } else {
    if (!files.length || photos.length + files.length > 9) throw new BadRequestError("每个图集最多 9 张");
    if (old.getBool("published")) require(__hooks + "/_patrol.js").guard(e.app, "media");
    e.record.set("photo", photos.concat(files));
  }
  e.record.set("revision", old.getInt("revision") + 1);
  require(__hooks + "/_mediaquota.js").commit(e, "update");
}, "owned_albums");

// 每张照片只引用一次，排序跟随点选顺序。照片仍由原图集的读取规则保护。
routerAdd("POST", "/api/lemo/cabinet/album-lead", e => {
  const { model, picks, whole } = e.requestInfo().body;
  const owner = e.auth.id;
  if (typeof model !== "string" || !/^[a-zA-Z0-9]{15}$/.test(model) || !Array.isArray(picks) || picks.length > 9)
    throw new BadRequestError("首图集最多九张");
  if (e.auth.getBool("isBanned")) throw new ForbiddenError();
  require(__hooks + "/_ratecounters.js").enforce(e, [
    { bucket: "album_lead:" + owner, windowSeconds: 60, limitEnv: "LEMO_ALBUM_LEAD_MINUTE", fallback: 30, message: "修改太频繁，请稍后再试" },
  ]);
  e.app.runInTransaction(tx => {
    const parent = tx.findRecordById("owned_models", model);
    if (parent.getString("ownerId") !== owner) throw new ForbiddenError();
    const records = tx.findRecordsByFilter("owned_albums", "model={:model} && ownerId={:owner}", "", 0, 0, {model, owner});
    const orders = new Map();
    for (let n = 0; n < picks.length; n++) {
      const ref = picks[n];
      if (typeof ref !== "string" || !/^[a-zA-Z0-9]{15}:[0-8]$/.test(ref) || picks.indexOf(ref) !== n)
        throw new BadRequestError("照片选择无效");
      const [id, index] = ref.split(":");
      const album = records.find(r => r.id === id);
      if (!album || !album.getStringSlice("photo")[Number(index)]) throw new BadRequestError("图集照片已变更，请刷新");
      orders.set(id, (orders.get(id) || "") + index + ":" + n + ",");
    }
    if (whole) {
      const selected = records.find(r => r.id === whole);
      if (!selected || orders.size !== 1 || picks.length !== selected.getStringSlice("photo").length ||
          picks.some((ref,i) => ref !== whole + ":" + i)) throw new BadRequestError("主图集已变更，请刷新");
    }
    for (const album of records) {
      const lead = album.id === whole ? "all" : orders.get(album.id) || "";
      if (lead !== album.getString("lead")) {
        album.set("lead", lead);
        album.set("revision", album.getInt("revision") + 1);
        tx.save(album);
      }
    }
  });
  return e.json(200, {ok:true});
}, $apis.requireAuth("users"));
