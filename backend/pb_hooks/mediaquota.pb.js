/// <reference path="../pb_data/types.d.ts" />
/**
 * R-11：媒体配额只读对账路由 + 账本重算 cron。
 *
 * `POST /api/lemo/media/reconcile` —— 管理员或持有内部密钥的运维调用。
 *   - 只统计、只报告，**绝不删除任何文件、绝不改任何记录**；
 *   - orphanFiles：磁盘有、字段未引用（含写盘成功但记录未落库的失败上传残留、
 *     记录已删但 storage 目录残留）；
 *   - missingFiles：字段引用、磁盘真实缺失（逐文件存在性检查，数据损坏信号）。
 *
 * 配额本身在写入路径上强制（`_mediaquota.js` 的 commit/commitDelete 调用点 +
 * `media_usage` 账本的原子预留）；本路由只让运维看见“账实差异”，清理仍由人决定。
 * `media_usage_recalc` cron 每 10 分钟按磁盘真实文件重算账本，并清理崩溃残留预留。
 *
 * 拒绝分支 throw 不 next；放行直接返回 JSON（路由无下游链）。
 */
routerAdd("POST", "/api/lemo/media/reconcile", (e) => {
  let authorized = false;
  let reason = "";
  try {
    if (e.auth) {
      if (e.auth.isSuperuser()) {
        authorized = true;
      } else if (typeof e.auth.collection === "function"
        && e.auth.collection().name === "users"
        && e.auth.getBool("isAdmin")) {
        authorized = true;
      }
    }
  } catch (err) {
    authorized = false;
    reason = String(err);
  }
  if (!authorized) {
    const key = $os.getenv("LEMO_INTERNAL_SECRET") || "";
    let header = "";
    try { header = e.request.header.get("X-Lemo-Internal-Key") || ""; } catch (err) { header = ""; }
    if (!key || header !== key) {
      console.log("[mediaquota] 对账未授权 " + reason);
      throw new ApiError(403, "无权执行媒体对账");
    }
  }

  let limit = 1000;
  try {
    const raw = Number(e.requestInfo().body.limit || "");
    if (Number.isSafeInteger(raw) && raw > 0 && raw <= 5000) limit = raw;
  } catch (err) {
    limit = 1000;
  }

  let report;
  try {
    const quota = require(__hooks + "/_mediaquota.js");
    report = quota.reconcile(limit);
    const caps = quota.caps();
    const owners = e.app.findRecordsByFilter("users", "", "-created", limit, 0);
    let totalBytes = 0;
    let totalFiles = 0;
    for (const owner of owners) {
      const used = quota.usage(owner.id);
      totalBytes += used.bytes;
      totalFiles += used.files;
    }
    report.ownersScanned = owners.length;
    report.totalBytes = totalBytes;
    report.totalFiles = totalFiles;
    report.caps = caps;
  } catch (err) {
    console.log("[mediaquota] 对账失败: " + err);
    throw new ApiError(503, "媒体对账暂时不可用，请稍后重试");
  }

  report.ok = true;
  report.readonly = true;
  return e.json(200, report);
}, $apis.requireAuth("users", "_superusers"));

/**
 * 账本自愈 cron（每 10 分钟，错开整点）：
 *   ① 按磁盘真实文件重算每个 owner 的 bytes/files（覆盖结算失败/直删漂移）；
 *   ② 清理 updated 早于 10 分钟仍残留 reserved* 的崩溃预留（清前逐条记日志）；
 *   ③ 清理已注销用户的残留账本行。
 * 扫描/写库异常只记日志，绝不影响主服务；下一轮继续纠偏。
 * cron handler 无事件参数（不存在钩子链，无需 e.next()），$app 是全局绑定。
 */
cronAdd("media_usage_recalc", "*/10 * * * *", () => {
  try {
    const quota = require(__hooks + "/_mediaquota.js");
    const summary = quota.recalc();
    console.log("[mediaquota] 账本重算完成 owners=" + summary.owners +
      " staleReservedCleared=" + summary.staleCleared);
  } catch (err) {
    console.log("[mediaquota] 账本重算失败（等待下一轮）: " + err);
  }
});
