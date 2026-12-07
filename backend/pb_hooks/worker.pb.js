/// <reference path="../pb_data/types.d.ts" />
// 清理只需要“是否仍被引用”这一位。集合 listRule 的空页不能作为不存在的证据。
routerAdd("GET", "/api/lemo/worker/asset-reference", (e) => {
  if (!e.auth || (!e.auth.isSuperuser() && e.auth.collection().name !== "processing_workers")) {
    return e.json(403, { error: "需要加工服务身份" });
  }
  const job = e.app.findRecordById("upload_jobs", String(e.requestInfo().query.jobId || ""));
  const input = job.getString("inputKey");
  const output = job.getString("outputKey");
  const refs = e.app.findRecordsByFilter("mod_parts",
    "(glbKey != '' && glbKey = {:input}) || (processedKey != '' && processedKey = {:output})",
    "", 1, 0, { input, output });
  return e.json(200, { referenced: !!refs.length || !job.getString("partDeletedAt") });
});

/* ---------- B2（ROADMAP 批 1）：运营显式重试 ----------
 * failed 停住等人是既有设计；本路由给运营一个显式重试口（作者侧只读摘要，见
 * /api/mod-parts/job-status）。去重闸：同 part+inputKey 已有 pending/running 即拒，
 * 保证重复点重试只产生一次有效加工；swept=对象已清理，重试无意义→指回重新上传。
 * attempts 保留作历史；error 清空给 worker 新一轮写。app.save 直写绕规则（超管/管理员通道同款）。 */
routerAdd("POST", "/api/lemo/job-retry", (e) => {
  try {
    const auth = e.auth;
    if (!auth) return e.json(401, { ok: false, error: "请先登录" });
    if (!auth.isSuperuser()) {
      let me;
      try {
        me = e.app.findRecordById("users", auth.id);
      } catch (err) {
        return e.json(401, { ok: false, error: "请先登录" });
      }
      if (!me.getBool("isAdmin")) return e.json(403, { ok: false, error: "需要管理员权限" });
    }
    const id = String((e.requestInfo().body || {}).jobId || "");
    if (!id) return e.json(400, { ok: false, error: "缺 jobId" });
    let job;
    try {
      job = e.app.findRecordById("upload_jobs", id);
    } catch (err) {
      return e.json(404, { ok: false, error: "任务不存在" });
    }
    const st = job.getString("status");
    if (st === "pending" || st === "running") return e.json(400, { ok: false, error: "任务已在队列中，不必重复重试" });
    if (st !== "failed") return e.json(400, { ok: false, error: st === "swept" ? "对象已清理，请重新上传模型" : "只有失败任务可重试" });
    const dup = e.app.findRecordsByFilter(
      "upload_jobs",
      "partId = {:p} && inputKey = {:k} && id != {:id} && (status = 'pending' || status = 'running')",
      "", 1, 0,
      { p: job.getString("partId"), k: job.getString("inputKey"), id }
    );
    if (dup.length) return e.json(400, { ok: false, error: "同文件已有任务在队列中，不必重复重试" });
    job.set("status", "pending");
    job.set("stage", "download");
    job.set("error", "");
    /* 手动重试 = 开启新一轮预算：历史 attempts 保留，retryBase 推到当前值 */
    job.set("retryBase", job.getInt("attempts"));
    job.set("leaseOwner", "");
    job.set("leaseToken", "");
    job.set("leaseUntil", "");
    e.app.save(job);
    return e.json(200, { ok: true, id, status: "pending" });
  } catch (err) {
    console.log("[worker] job-retry 异常: " + err);
    /* R-23：内部错误只进服务端日志，响应体给固定中文文案。 */
    return e.json(500, { ok: false, error: "操作失败，请稍后重试" });
  }
});
