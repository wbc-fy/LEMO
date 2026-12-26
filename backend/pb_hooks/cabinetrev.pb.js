/// <reference path="../pb_data/types.d.ts" />
/**
 * B5（ROADMAP 批 3）：收藏集/藏品编辑的版本校验（归属与可见性在迁移 1796000000
 *   的规则层收口；本钩子补"并发编辑"一维）。
 * 契约：客户端 PATCH 带 expectedUpdatedAt = 它读到的行 updated 值；
 *   与库中原值不符 = 别设备/别窗口先保存 → 400 提示刷新（B1 rev 同款教义，
 *   但这三集合无 rev 列，用 autodate updated 作版本 token，零迁移）。
 * 不带 expectedUpdatedAt 的旧客户端 PATCH 自然通过（向后兼容，同 B1 旧前端）。
 * 超管豁免（运营代改是职能）；匿名到不了这里（规则先拒）。
 * 拒绝分支 throw 不 next（§八.20 既有例外）；放行恒 e.next()。
 */
onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      let base = "";
      try {
        const info = e.requestInfo();
        const body = info.body || {};
        const query = info.query || {};
        base = String(body.expectedUpdatedAt || query.expectedUpdatedAt || "");
      } catch (err) {
        base = ""; // 读不到 = 不带基线，放行
      }
      const original = e.record.original();
      if (base && base !== original.getString("updated")) {
        throw new BadRequestError("这条内容已在别的设备保存过，请刷新获取最新内容再编辑");
      }
      /* R-04：ownerId 不可改；ownerHandle 由 ownerId 对应用户实时派生，客户端传值一律覆盖。
         这样既挡住“把自己的收藏集过户到他人主页”，也挡住 ownerHandle 伪造。 */
      const ownerId = original.getString("ownerId");
      e.record.set("ownerId", ownerId);
      let ownerHandle = "";
      try {
        const owner = e.app.findRecordById("users", ownerId);
        ownerHandle = owner.getString("handle") || "";
      } catch (err) { ownerHandle = ""; }
      e.record.set("ownerHandle", ownerHandle);
    }
    if (e.record.getBool("isPublic")) {
      require(__hooks + "/_phoneGate.js").check(e.auth);
    }
    require(__hooks + "/_patrol.js").review(e.app, e.record, "collection_sets", true);
    e.next();
  },
  "collection_sets"
);

onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      let base = "";
      try {
        const info = e.requestInfo();
        const body = info.body || {};
        const query = info.query || {};
        base = String(body.expectedUpdatedAt || query.expectedUpdatedAt || "");
      } catch (err) {
        base = "";
      }
      const original = e.record.original();
      if (base && base !== original.getString("updated")) {
        throw new BadRequestError("这条内容已在别的设备保存过，请刷新获取最新内容再编辑");
      }
      // 已混合存储的相册只能经确认接口修改，禁止旧客户端覆盖后超过九张。
      if (original.getString("cloudPhotos") &&
          e.record.getString("photo") !== original.getString("photo")) {
        throw new BadRequestError("请在新版展柜管理照片");
      }
      /* R-04：藏品归属不可由更新体改走（创建侧由 cabinetprivacy 钉死）。 */
      e.record.set("ownerId", original.getString("ownerId"));
      // 只能由现有本人回填；省略字段时保留库中的值。
      if (e.auth.id && e.auth.id === original.getString("ownerId") && e.auth.id === e.record.getString("ownerId")
        && typeof e.auth.collection === "function" && e.auth.collection().name === "users") {
        const body = new DynamicModel({ price: nullFloat(), note: nullString(), buildLog: nullArray() });
        body.price = original.getFloat("price");
        body.note = original.getString("note");
        body.buildLog = JSON.parse(original.getString("buildLog") || "null");
        e.bindBody(body);
        for (const name of ["price", "note", "buildLog"]) e.record.set(name, body[name]);
      }
    }
    /* R-11：换图计入用户媒体总容量（原子预留 → 放行 → 结算），失败关闭。 */
    require(__hooks + "/_patrol.js").review(e.app, e.record, "owned_models", true);
    require(__hooks + "/_mediaquota.js").commit(e, "update");
  },
  "owned_models"
);

onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      let base = "";
      try {
        const info = e.requestInfo();
        const body = info.body || {};
        const query = info.query || {};
        base = String(body.expectedUpdatedAt || query.expectedUpdatedAt || "");
      } catch (err) {
        base = "";
      }
      const original = e.record.original();
      if (base && base !== original.getString("updated")) {
        throw new BadRequestError("这条内容已在别的设备保存过，请刷新获取最新内容再编辑");
      }
      // 已混合存储的相册只能经确认接口修改，禁止旧客户端覆盖后超过九张。
      if (original.getString("cloudPhotos") &&
          e.record.getString("photo") !== original.getString("photo")) {
        throw new BadRequestError("请在新版展柜管理照片");
      }
      /* R-04：虚拟藏品归属不可改。 */
      e.record.set("ownerId", original.getString("ownerId"));
    }
    /* R-11：虚拟藏品换图计入用户媒体总容量（原子预留 → 放行 → 结算），失败关闭。 */
    require(__hooks + "/_patrol.js").review(e.app, e.record, "virtual_collectibles", true);
    require(__hooks + "/_mediaquota.js").commit(e, "update");
  },
  "virtual_collectibles"
);

/* R-04：构建进度是私有行；ownerId 必须钉死，防止把进度过户/注入他人。 */
onRecordUpdateRequest(
  (e) => {
    if (e.auth && !e.auth.isSuperuser()) {
      const original = e.record.original();
      e.record.set("ownerId", original.getString("ownerId"));
    }
    e.next();
  },
  "build_sessions"
);
