/// <reference path="../pb_data/types.d.ts" />
// 处置状态、目标动作和审计在同一写事务。请求之间不能覆盖已有结论。
routerAdd("POST", "/api/lemo/admin/resolve-report", (e) => {
  if (!e.auth) return e.json(401, { ok: false, error: "请先登录" });
  const body = e.requestInfo().body || {};
  const id = String(body.id || "");
  const status = body.status;
  if (!id || (status !== "resolved" && status !== "rejected") || (body.removeTarget === true && status !== "resolved")) {
    return e.json(400, { ok: false, error: "举报处置参数不正确" });
  }
  let http = 200;
  let result = { ok: true };
  e.app.runInTransaction((tx) => {
    if (!e.auth.isSuperuser() && (e.auth.collection().name !== "users" ||
        !tx.findRecordById("users", e.auth.id).getBool("isAdmin"))) {
      http = 403;
      result = { ok: false, error: "需要管理员权限" };
      return;
    }
    const rows = tx.findRecordsByFilter("reports", "id={:id}", "", 1, 0, { id });
    const report = rows[0];
    if (!report) {
      http = 404;
      result = { ok: false, error: "举报不存在" };
      return;
    }
    if (report.getString("status") !== "pending") {
      http = 409;
      result = { ok: false, error: "这条举报已被处理，请刷新查看最新结果" };
      return;
    }
    const kind = report.getString("targetKind");
    const targetId = report.getString("targetId");
    const collection = kind === "message" ? "private_messages" : kind === "comment" ? "comments" : "posts";
    const target = tx.findRecordsByFilter(collection, (kind === "message" ? "id" : "legacyId") + "={:targetId}", "", 1, 0, { targetId })[0];
    const filed = tx.findRecordsByFilter("report_audit", "reportId={:id} && action='filed'", "", 1, 0, { id })[0];
    let targetState = target ? target.getString("status") : "missing";
    if (body.removeTarget === true && target) {
      if (kind === "message") {
        target.set("deletedForSender", true);
        target.set("deletedForRecipient", true);
        tx.save(target);
        targetState = "hidden";
      } else {
        tx.delete(target);
        targetState = "deleted";
      }
    }
    report.set("status", status);
    report.set("handlerId", e.auth.id);
    report.set("resolvedAt", new Date().toISOString());
    report.set("resultNote", String(body.resultNote || "").trim().slice(0, 500));
    tx.save(report);
    tx.save(new Record(tx.findCollectionByNameOrId("report_audit"), {
      reportId: id, handlerId: e.auth.id, handleNote: String(body.handleNote || "").trim().slice(0, 500),
      beforeState: filed ? filed.getString("beforeState") : "", afterState: targetState, action: status,
    }));
    result = { ok: true, targetState };
  });
  return e.json(http, result);
});

onRecordCreateRequest((e) => {
  if (e.auth && !e.auth.isSuperuser()) {
    e.record.set("status", "pending");
    e.record.set("handlerId", "");
    e.record.set("resolvedAt", "");
    e.record.set("resultNote", "");
  }
  e.next();
}, "reports");
