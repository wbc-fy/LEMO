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
    if (!auth.isSuperuser() && auth.collection().name !== "users") return e.json(403, { ok: false, error: "需要站内用户身份" });
    const id = String((e.requestInfo().body || {}).jobId || "");
    if (!id) return e.json(400, { ok: false, error: "缺 jobId" });
    let status = 200;
    let message = "";
    e.app.runInTransaction((tx) => {
      const user = auth.isSuperuser() ? null : tx.findRecordById("users", auth.id);
      const isAdmin = auth.isSuperuser() || user.getBool("isAdmin");
      const job = tx.findRecordsByFilter("upload_jobs", "id={:id}", "", 1, 0, { id })[0];
      if (!job || (!isAdmin && job.getString("ownerId") !== auth.id)) {
        status = 404;
        message = "任务不存在";
        return;
      }
      const st = job.getString("status");
      const partId = job.getString("partId");
      const key = job.getString("inputKey");
      if (st !== "failed" || job.getString("stage") === "swept" || job.getString("partDeletedAt")) {
        status = 400;
        message = st === "pending" || st === "running" ? "任务已在队列中"
          : st === "swept" || job.getString("stage") === "swept" ? "对象已清理，请重新上传模型"
          : "这条任务不可重试";
        return;
      }
      if (!isAdmin) {
        const part = tx.findRecordsByFilter("mod_parts", "id={:partId} && authorId={:owner} && glbKey={:key} && status!='hidden'",
          "", 1, 0, { partId, owner: auth.id, key })[0];
        const problem = job.getString("error").replace(/\bkey=\S+/gi, "");
        const transient = /\b(?:429|5\d\d)\b|timeout|ETIMEDOUT|ECONN|socket/i.test(problem);
        const missingOrOversize = /\b404\b|NoSuchKey|EntityTooLarge|size|超限/i.test(problem);
        const corrupt = !transient && /gltf|glb|draco|mesh|parse|JSON|accessor/i.test(problem);
        const banUntil = Date.parse(user.getString("bannedUntil").replace(" ", "T"));
        const banned = user.getBool("isBanned") && (!Number.isFinite(banUntil) || banUntil > Date.now());
        if (!part || banned || job.getInt("attempts") >= 5 || missingOrOversize || corrupt) {
          status = 400;
          message = "此任务无法自动重试，请检查文件或联系运营";
          return;
        }
      }
      const dup = tx.findRecordsByFilter("upload_jobs",
        "partId={:partId} && inputKey={:key} && id!={:id} && (status='pending' || status='running')",
        "", 1, 0, { partId, key, id });
      if (dup.length) {
        status = 400;
        message = "同文件已有任务在队列中";
        return;
      }
      job.set("status", "pending");
      job.set("stage", "download");
      job.set("error", "");
      tx.save(job);
    });
    return status === 200 ? e.json(200, { ok: true, id, status: "pending" }) : e.json(status, { ok: false, error: message });
  } catch (err) {
    console.log("[worker] job-retry 异常: " + err);
    return e.json(500, { ok: false, error: String(err) });
  }
});
