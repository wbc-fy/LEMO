// modparts.pb.js 负责注册。请求状态只在调用期间持有。
function created(e) {
  try {
    // ⚠ 常量必须在 handler 体内（LESSONS §八.8：顶层 const 在 handler 里同样
    //   ReferenceError，而离线 harness 整文件求值拿得到 → npm test 恒绿抓不到）
    const PREFIX = "mod-parts/";
    const key = e.record.getString("glbKey");
    const owner = e.record.getString("authorId");
    // 只给「本人前缀下的真上传件」入队。运营/种子行的 glbKey 可能指向别的路径
    // （如 lm01/parts.glb 随镜像分发、不在业务桶里），拿它去取件必然失败，
    // 只会造出一条注定 failed 的任务行污染队列与转化率分母。
    if (!key || key.indexOf(PREFIX) !== 0 || !owner) return;
    // 新票据已在绑定作品的同一数据库事务内入队；保留旧客户端的入队路径。
    if (key.startsWith(PREFIX + owner + "/ticket-")) return;
    const col = e.app.findCollectionByNameOrId("upload_jobs");
    e.app.save(
      new Record(col, {
        partId: e.record.id,
        ownerId: owner,
        status: "pending",
        stage: "download",
        inputKey: key,
        attempts: 0,
      })
    );
  } catch (err) {
    console.log("[modparts] 入队失败（改件行已建，加工需人工补任务）: " + err);
  } finally {
    e.next(); // 续钩子链（realtime 广播在后），覆盖上面的早退路径
  }
}

function deleted(e) {
  try {
    const pid = e.record.id;
    for (const name of ["mod_part_kits", "mod_part_likes", "mod_part_favorites"]) {
      for (const record of e.app.findRecordsByFilter(name, "partId = {:pid}", "", 0, 0, { pid })) {
        try {
          e.app.delete(record);
        } catch (err) {
          console.log("[modparts] 改件关联清理失败 " + name + " " + pid + ": " + err);
        }
      }
    }
  } catch (err) {
    console.log("[modparts] 级联清理失败（父行已删，链接行成孤儿）: " + err);
  } finally {
    e.next();
  }
}

function processed(e) {
  try {
    const rec = e.record;
    if (rec.getString("status") !== "succeeded") return;
    const pid = rec.getString("partId");
    if (!pid) return;
    const out = rec.getString("outputKey");
    const pieces = rec.getInt("pieces");
    const part = e.app.findRecordById("mod_parts", pid);
    if (part.getString("authorId") !== rec.getString("ownerId") ||
        part.getString("glbKey") !== rec.getString("inputKey")) return;
    let changed = false;
    if (out && part.getString("processedKey") !== out) {
      part.set("processedKey", out);
      changed = true;
    }
    if (pieces > 0 && part.getInt("pieceCount") !== pieces) {
      part.set("pieceCount", pieces);
      changed = true;
    }
    if (!changed) return;
    e.app.save(part);
    console.log("[modparts] 改件 " + pid + " 产物键/分件数已回写（播放端可播加工件、卡片显分件数）");
  } catch (err) {
    console.log("[modparts] 产物键/分件数回写失败（播放端将回落原始件）: " + err);
  } finally {
    e.next();
  }
}

module.exports = { created, deleted, processed };
