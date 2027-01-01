/// <reference path="../pb_data/types.d.ts" />
function cabinetConflict() {
  const message = "这条内容已在别的设备保存过，请刷新获取最新内容再编辑";
  return new BadRequestError(message, { expectedUpdatedAt: new ValidationError("cabinet_conflict", message) });
}

// 先拦截已过期的表单。只在核心写入时持有事务，媒体配额预留和结算仍在事务外。
function cabinetWrite(e, table) {
  if (!e.auth || e.auth.isSuperuser()) return () => e.next();
  const info = e.requestInfo();
  const base = String((info.body || {}).expectedUpdatedAt || (info.query || {}).expectedUpdatedAt || "");
  const change = table === "owned_models" && info.body?.kitChange;
  if (change && !base) throw cabinetConflict();
  if (!base) return () => e.next();
  if (base !== e.record.original().getString("updated")) throw cabinetConflict();
  return () => {
    const app = e.app;
    try {
      app.runInTransaction(tx => {
        e.app = tx;
        // table 只来自三个钩子中的常量。两个请求即使都读到了旧记录，也只有一个可继续。
        const lock = tx.db().newQuery("UPDATE " + table + " SET updated=updated WHERE id={:id} AND updated={:base}")
          .bind({ id: e.record.id, base }).execute();
        if (!lock.rowsAffected()) throw cabinetConflict();
        if (change) require(__hooks + "/_cabinetKit.js").replace(tx, e, change, cabinetConflict);
        e.next();
      });
    } finally {
      e.app = app;
    }
  };
}

module.exports = { cabinetWrite };
