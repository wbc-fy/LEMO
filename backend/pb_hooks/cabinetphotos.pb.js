/// <reference path="../pb_data/types.d.ts" />
// 浏览器只能经 Next 签发或核验。内部密钥不能代替用户会话。
routerAdd(
  "POST",
  "/api/lemo/cabinet/photos",
  (e) => {
    const secret = $os.getenv("PHOTO_INTERNAL_KEY");
    if (!secret || secret !== e.request.header.get("X-Photo-Key")) throw new ForbiddenError();
    const { action, items, collection, recordId, keep, remove, base } = e.requestInfo().body;
    const owner = e.auth.id;
    if (action === "reserve") require(__hooks + "/_cabinetUploadLimit.js")(e, owner);
    let result;
    e.app.runInTransaction((tx) => {
      const user = tx.findRecordById("users", owner);
      const until = user.getString("bannedUntil");
      if (user.getBool("isBanned") && (!until || until >= new Date().toISOString().replace("T", " ")))
        throw new ForbiddenError();
      const query = (sql, args) => tx.db().newQuery(sql).bind(args);
      if (action === "reserve") {
        // 同时计入本地存储已用和正在预留的额度。
        const usage = new DynamicModel({ n: 0, b: 0 });
        query("SELECT count(*) n, coalesce(sum(bytes),0) b FROM cabinet_objects WHERE owner={:owner} AND target!='purged'", {
          owner,
        }).one(usage);
        const bytes = items.reduce((n, s) => n + s[0] + s[1] + s[2], 0);
        const local = new DynamicModel({ n: 0, b: 0 });
        query("SELECT coalesce(sum(files+reservedFiles),0) n, coalesce(sum(bytes+reservedBytes),0) b FROM media_usage WHERE ownerId={:owner}", {owner}).one(local);
        const cap = require(__hooks + "/_mediaquota.js").caps();
        if (local.n + usage.n + items.length > cap.files || local.b + usage.b + bytes > cap.bytes)
          throw new ApiError(429, "照片空间不足");
        result = items.map((s) => {
          const id = $security.randomString(28);
          query(
            "INSERT INTO cabinet_objects(id,owner,sizes,bytes,created) VALUES({:id},{:owner},{:sizes},{:bytes},{:now})",
            { id, owner, sizes: JSON.stringify(s), bytes: s[0] + s[1] + s[2], now: Date.now() },
          ).execute();
          return { id, sizes: s };
        });
        return;
      }
      if (!["owned_models", "virtual_collectibles"].includes(collection)) throw new BadRequestError();
      const row = tx.findRecordById(collection, recordId);
      if (row.getString("ownerId") !== owner) throw new ForbiddenError();
      const target = collection + "/" + recordId;
      const cloud = row.getString("cloudPhotos").split(",").filter(Boolean);
      const ids = cloud.map((x) => x.slice(0, 28));
      const objects = items.map((id) => {
        const obj = new DynamicModel({ sizes: "", target: "" });
        query("SELECT sizes,target FROM cabinet_objects WHERE owner={:owner} AND id={:id}", {
          owner,
          id,
        }).one(obj);
        if (obj.target && obj.target !== target) throw new ForbiddenError();
        return { id, sizes: JSON.parse(obj.sizes), bound: !!obj.target };
      });
      if (action === "inspect") {
        result = objects;
        return;
      }
      const old = row.getStringSlice("photo");
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      if (action === "hd") {
        if (items.some((id) => !ids.includes(id))) throw new BadRequestError();
        // 高清就绪不改变编辑版本，避免使正在编辑的表单失效。
        const value = ids.map((id, i) => (items.includes(id) ? id + "+" : cloud[i])).join(",");
        query("UPDATE " + collection + " SET cloudPhotos={:value} WHERE id={:recordId}", {
          value,
          recordId,
        }).execute();
        result = { ready: true };
        return;
      }

      const current = old.concat(ids.map((id) => "oss:" + id));
      const wanted = keep.concat(items.map((id) => "oss:" + id));
      if (!same(current, wanted)) {
        if (
          (base && base !== row.getString("updated")) ||
          objects.some((o) => o.bound) ||
          !same(
            current.filter((k) => !remove.includes(k)),
            keep,
          ) ||
          !same(current.filter((k) => !keep.includes(k)).sort(), remove.slice().sort())
        ) {
          throw new BadRequestError("照片已变化，请刷新");
        }
        const retained = cloud.filter((x) => keep.includes("oss:" + x.slice(0, 28)));
        row.set(
          "photo",
          old.filter((k) => keep.includes(k)),
        );
        row.set("cloudPhotos", retained.concat(items).join(","));
        require(__hooks + "/_patrol.js").review(tx,row,collection,true,true);
        tx.save(row);
        for (const id of items)
          query("UPDATE cabinet_objects SET target={:target} WHERE id={:id}", { target, id }).execute();
      }
      result = row;
    });
    return e.json(200, result);
  },
  $apis.requireAuth("users"),
);

// 与原有展柜公开读取规则一致。仅允许签发仍在原记录中的已绑定照片。
routerAdd("GET", "/api/lemo/cabinet/read/{id}", (e) => {
  const secret = $os.getenv("PHOTO_INTERNAL_KEY");
  if (!secret || secret !== e.request.header.get("X-Photo-Key")) throw new ForbiddenError();
  const id = e.request.pathValue("id");
  const obj = new DynamicModel({ owner: "", target: "" });
  try {
    e.app.db().newQuery("SELECT owner,target FROM cabinet_objects WHERE id={:id}").bind({ id }).one(obj);
    const [collection, recordId] = obj.target.split("/");
    if (!["owned_models", "virtual_collectibles"].includes(collection)) throw new NotFoundError();
    const row = e.app.findRecordById(collection, recordId);
    const photos = row.getString("cloudPhotos").split(",");
    if (row.getString("ownerId") !== obj.owner || !(e.auth && e.auth.getBool("isAdmin") && !e.auth.getBool("isBanned") && row.getString("reviewKey").startsWith("wait_")) && !e.app.canAccessRecord(row, e.requestInfo(), row.collection().viewRule) ||
        !(photos.includes(id) || photos.includes(id + "+"))) throw new NotFoundError();
    return e.json(200, { hd: photos.includes(id + "+") });
  } catch {
    throw new NotFoundError();
  }
});

// 摘除后尽快删对象并刷新三个档位。保留墓碑，过了上传票据窗口再清一次，防止迟到写入。
cronAdd("cabinet_photo_gc", "* * * * *", () => {
  const key = $os.getenv("PHOTO_INTERNAL_KEY"), url = $os.getenv("PHOTO_GC_URL");
  if (!key || !url) return;
  const rows = arrayOf(new DynamicModel({ id: "", target: "" }));
  $app.runInTransaction((tx) => {
    tx.db().newQuery(
      "SELECT id,target FROM cabinet_objects c WHERE (target NOT IN ('','purged') OR created < {:cut}) AND " +
      ["owned_models", "virtual_collectibles"].map((t) =>
        "NOT EXISTS (SELECT 1 FROM " + t +
        " r WHERE r.id=substr(c.target,-15) AND c.target='" + t +
        "/'||r.id AND instr(r.cloudPhotos,c.id)>0)"
      ).join(" AND ") + " ORDER BY CASE WHEN target IN ('refresh','trash') THEN 1 ELSE 0 END, created LIMIT 50"
    ).bind({ cut: Date.now() - 86400000 }).all(rows);
    for (const r of rows) {
      const state = !r.target || r.target === "trash" || r.target === "purged" ? "trash" : "refresh";
      tx.db().newQuery("UPDATE cabinet_objects SET target={:state} WHERE id={:id}")
        .bind({ state, id: r.id }).execute();
      r.target = state;
    }
  });
  for (const r of rows) {
    const send = (suffix) => $http.send({
      url: url + suffix, method: "POST",
      headers: { "Content-Type": "application/json", "X-Photo-Key": key },
      body: JSON.stringify({ action: "delete", id: r.id }), timeout: 20,
    }).statusCode === 204;
    try {
      if (!send("")) continue;
      if (r.target === "refresh") {
        if (!send("/purge")) continue;
        $app.db().newQuery("UPDATE cabinet_objects SET target='purged',created={:now} WHERE target='refresh' AND id={:id}")
          .bind({ now: Date.now(), id: r.id }).execute();
      } else {
        $app.db().newQuery("DELETE FROM cabinet_objects WHERE target='trash' AND id={:id}")
          .bind({ id: r.id }).execute();
      }
    } catch {
      console.warn("展柜照片回收暂不可用，将重试");
    }
  }
});
