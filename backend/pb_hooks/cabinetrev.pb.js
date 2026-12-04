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
      if (base && base !== e.record.original().getString("updated")) {
        throw new BadRequestError("这条内容已在别的设备保存过，请刷新获取最新内容再编辑");
      }
    }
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
    e.next();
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
      if (base && base !== e.record.original().getString("updated")) {
        throw new BadRequestError("这条内容已在别的设备保存过，请刷新获取最新内容再编辑");
      }
    }
    e.next();
  },
  "virtual_collectibles"
);
