/// <reference path="../pb_data/types.d.ts" />
/**
 * Worker 任务可靠性路由（2026-12-06，P2 第三批）。
 *
 * 为什么不是 worker 直接 PATCH upload_jobs：
 *   PocketBase 的规则更新只能按 id 做，没有"WHERE status='pending'"这种条件写，
 *   于是"先查再改"必然存在并发窗口。这里用 e.app.db() 的条件更新 + rowsAffected
 *   把领取/续租/结算/回收变成原子操作；authorization 与 worker.pb.js 同款
 *   （processing_workers 身份，或超管用于运维/测试）。
 *
 * 协议（全部 POST，JSON）：
 *   /api/lemo/worker/jobs/claim    {workerId, leaseMs, maxAttempts}
 *       → {ok, job|null}；条件 UPDATE ... WHERE status='pending'，抢到才返回；
 *         attempts 已用尽的 pending 行就地转 failed 终态。
 *   /api/lemo/worker/jobs/heartbeat {jobId, workerId, leaseMs, stage?}
 *       → {ok} / 409 lost_lease；只有 leaseOwner 本人且 status='running' 才续租。
 *   /api/lemo/worker/jobs/settle   {jobId, workerId, status, stage?, error?, ...产物字段}
 *       → {ok, retry?:true} / 409 lost_lease；失败时 attempts<maxAttempts 回 pending 重试，
 *         否则落 failed 终态（重试次数上限在这里收口）。
 *   /api/lemo/worker/jobs/reclaim  {maxAttempts}
 *       → {reclaimed, failed}；只回收**租约已过期**的 running（不再无差别抢别人的任务），
 *         分页循环到取空（修掉旧实现只处理前 50 条）。
 *
 * 幂等：领取靠 status 条件；结算靠 leaseOwner + status 条件——同一任务重复结算/旧租约
 *   回写只会 rowsAffected=0（409 lost_lease），不会把 succeeded 改回 running。
 * 改本文件必须重启 serve 才生效（铁律①）；handler 内联，不引用顶层函数。
 */

routerAdd("POST", "/api/lemo/worker/jobs/claim", (e) => {
  try {
    if (!e.auth) return e.json(401, { ok: false, error: "需要加工身份" });
    let allowed = false;
    try { allowed = e.auth.isSuperuser(); } catch (err) { allowed = false; }
    if (!allowed) {
      let cname = "";
      try { cname = e.auth.collection().name; } catch (err) { cname = ""; }
      if (cname !== "processing_workers") return e.json(403, { ok: false, error: "需要加工服务身份" });
    }
    const body = e.requestInfo().body || {};
    const workerId = String(body.workerId || "").trim();
    if (!workerId) return e.json(400, { ok: false, error: "缺少 workerId" });
    const leaseMs = Math.max(5000, parseInt(body.leaseMs, 10) || 60000);
    const maxAttempts = Math.max(1, parseInt(body.maxAttempts, 10) || 3);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString().replace("T", " ");
    const until = new Date(nowMs + leaseMs).toISOString().replace("T", " ");

    for (let round = 0; round < 5; round++) {
      let rows = [];
      try {
        rows = e.app.findRecordsByFilter("upload_jobs", "status = 'pending'", "created", 1, 0);
      } catch (err) { rows = []; }
      if (!rows.length) return e.json(200, { ok: true, job: null });

      const cand = rows[0];
      const attempts = cand.getInt("attempts");
      if (attempts >= maxAttempts) {
        /* 重试次数已用尽：不等 worker 领走，直接落 failed 终态 */
        e.app.db().newQuery(
          "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseUntil = '', updated = {:n} " +
          "WHERE id = {:id} AND status = 'pending'"
        ).bind({
          e: "重试次数用尽（" + attempts + "/" + maxAttempts + "）",
          n: now,
          id: String(cand.id),
        }).execute();
        continue;
      }

      const claimed = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'running', stage = 'download', " +
        "attempts = COALESCE(attempts, 0) + 1, leaseOwner = {:w}, leaseUntil = {:u}, error = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'pending'"
      ).bind({ w: workerId, u: until, n: now, id: String(cand.id) }).execute();

      if (claimed.rowsAffected() === 1) {
        const rec = e.app.findRecordById("upload_jobs", String(cand.id));
        return e.json(200, { ok: true, job: rec.publicExport() });
      }
      /* 被别的 worker 抢先 → 继续找下一条 */
    }
    return e.json(200, { ok: true, job: null, raced: true });
  } catch (err) {
    console.log("[workerjobs] claim 异常: " + err);
    return e.json(500, { ok: false, error: "领取任务失败" });
  }
});

routerAdd("POST", "/api/lemo/worker/jobs/heartbeat", (e) => {
  try {
    if (!e.auth) return e.json(401, { ok: false, error: "需要加工身份" });
    let allowed = false;
    try { allowed = e.auth.isSuperuser(); } catch (err) { allowed = false; }
    if (!allowed) {
      let cname = "";
      try { cname = e.auth.collection().name; } catch (err) { cname = ""; }
      if (cname !== "processing_workers") return e.json(403, { ok: false, error: "需要加工服务身份" });
    }
    const body = e.requestInfo().body || {};
    const jobId = String(body.jobId || "").trim();
    const workerId = String(body.workerId || "").trim();
    if (!jobId || !workerId) return e.json(400, { ok: false, error: "缺少 jobId/workerId" });
    const leaseMs = Math.max(5000, parseInt(body.leaseMs, 10) || 60000);
    const stage = String(body.stage || "");
    const now = new Date().toISOString().replace("T", " ");
    const until = new Date(Date.now() + leaseMs).toISOString().replace("T", " ");

    const result = stage
      ? e.app.db().newQuery(
          "UPDATE upload_jobs SET leaseUntil = {:u}, stage = {:s}, updated = {:n} " +
          "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w}"
        ).bind({ u: until, s: stage, n: now, id: jobId, w: workerId }).execute()
      : e.app.db().newQuery(
          "UPDATE upload_jobs SET leaseUntil = {:u}, updated = {:n} " +
          "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w}"
        ).bind({ u: until, n: now, id: jobId, w: workerId }).execute();

    if (result.rowsAffected() === 0) {
      return e.json(409, { ok: false, code: "lost_lease", error: "租约已失效（任务被回收或已被其他实例接管）" });
    }
    return e.json(200, { ok: true });
  } catch (err) {
    console.log("[workerjobs] heartbeat 异常: " + err);
    return e.json(500, { ok: false, error: "续租失败" });
  }
});

routerAdd("POST", "/api/lemo/worker/jobs/settle", (e) => {
  try {
    if (!e.auth) return e.json(401, { ok: false, error: "需要加工身份" });
    let allowed = false;
    try { allowed = e.auth.isSuperuser(); } catch (err) { allowed = false; }
    if (!allowed) {
      let cname = "";
      try { cname = e.auth.collection().name; } catch (err) { cname = ""; }
      if (cname !== "processing_workers") return e.json(403, { ok: false, error: "需要加工服务身份" });
    }
    const body = e.requestInfo().body || {};
    const jobId = String(body.jobId || "").trim();
    const workerId = String(body.workerId || "").trim();
    const status = String(body.status || "");
    if (!jobId || !workerId) return e.json(400, { ok: false, error: "缺少 jobId/workerId" });
    if (status !== "succeeded" && status !== "failed") {
      return e.json(400, { ok: false, error: "status 只支持 succeeded/failed" });
    }
    const maxAttempts = Math.max(1, parseInt(body.maxAttempts, 10) || 3);
    const now = new Date().toISOString().replace("T", " ");

    /* 归属校验：只有当前租约持有者、且任务仍在 running，才允许改变终态 */
    let job = null;
    try { job = e.app.findRecordById("upload_jobs", jobId); } catch (err) { job = null; }
    if (!job) return e.json(404, { ok: false, error: "任务不存在" });
    if (job.getString("status") !== "running" || job.getString("leaseOwner") !== workerId) {
      return e.json(409, { ok: false, code: "lost_lease", error: "租约已失效，结算被拒绝" });
    }

    if (status === "succeeded") {
      const outputKey = String(body.outputKey || "");
      if (!outputKey) return e.json(400, { ok: false, error: "缺少 outputKey" });
      const stage = String(body.stage || "verify");
      const updated = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'succeeded', stage = {:st}, outputKey = {:ok}, " +
        "originalBytes = {:ob}, optimizedBytes = {:op}, pieces = {:p}, error = '', " +
        "leaseOwner = '', leaseUntil = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w}"
      ).bind({
        st: stage, ok: outputKey,
        ob: parseInt(body.originalBytes, 10) || 0,
        op: parseInt(body.optimizedBytes, 10) || 0,
        p: parseInt(body.pieces, 10) || 0,
        n: now, id: jobId, w: workerId,
      }).execute();
      if (updated.rowsAffected() === 0) return e.json(409, { ok: false, code: "lost_lease" });
      return e.json(200, { ok: true, retry: false });
    }

    /* 失败：未达上限 → 回 pending 等下一轮（attempts 已在领取时 +1）；达到上限 → failed 终态 */
    const attempts = job.getInt("attempts");
    const message = String(body.error || "加工失败").slice(0, 500);
    if (attempts < maxAttempts) {
      const retried = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'pending', stage = 'download', error = {:e}, " +
        "leaseOwner = '', leaseUntil = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w}"
      ).bind({ e: message + "（将自动重试 " + attempts + "/" + maxAttempts + "）", n: now, id: jobId, w: workerId }).execute();
      if (retried.rowsAffected() === 0) return e.json(409, { ok: false, code: "lost_lease" });
      return e.json(200, { ok: true, retry: true });
    }
    const failed = e.app.db().newQuery(
      "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseUntil = '', updated = {:n} " +
      "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w}"
    ).bind({ e: message, n: now, id: jobId, w: workerId }).execute();
    if (failed.rowsAffected() === 0) return e.json(409, { ok: false, code: "lost_lease" });
    return e.json(200, { ok: true, retry: false });
  } catch (err) {
    console.log("[workerjobs] settle 异常: " + err);
    return e.json(500, { ok: false, error: "结算失败" });
  }
});

routerAdd("POST", "/api/lemo/worker/jobs/reclaim-one", (e) => {
  try {
    if (!e.auth) return e.json(401, { ok: false, error: "需要加工身份" });
    let allowed = false;
    try { allowed = e.auth.isSuperuser(); } catch (err) { allowed = false; }
    if (!allowed) {
      let cname = "";
      try { cname = e.auth.collection().name; } catch (err) { cname = ""; }
      if (cname !== "processing_workers") return e.json(403, { ok: false, error: "需要加工服务身份" });
    }
    const body = e.requestInfo().body || {};
    const jobId = String(body.jobId || "").trim();
    if (!jobId) return e.json(400, { ok: false, error: "缺少 jobId" });
    const maxAttempts = Math.max(1, parseInt(body.maxAttempts, 10) || 3);
    const now = new Date().toISOString().replace("T", " ");

    let job = null;
    try { job = e.app.findRecordById("upload_jobs", jobId); } catch (err) { job = null; }
    if (!job) return e.json(404, { ok: false, error: "任务不存在" });
    if (job.getString("status") !== "running") return e.json(200, { ok: true, action: null });

    const leaseUntil = job.getString("leaseUntil") || "";
    if (leaseUntil && leaseUntil >= now) return e.json(200, { ok: true, action: null }); // 未过期

    const attempts = job.getInt("attempts");
    if (attempts >= maxAttempts) {
      const r = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseUntil = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'running' AND (leaseUntil = '' OR leaseUntil < {:now})"
      ).bind({
        e: "租约过期且重试次数用尽（" + attempts + "/" + maxAttempts + "）",
        n: now, id: jobId, now,
      }).execute();
      return e.json(200, { ok: true, action: r.rowsAffected() === 1 ? "failed" : null });
    }
    const r = e.app.db().newQuery(
      "UPDATE upload_jobs SET status = 'pending', stage = 'download', error = {:e}, " +
      "leaseOwner = '', leaseUntil = '', updated = {:n} " +
      "WHERE id = {:id} AND status = 'running' AND (leaseUntil = '' OR leaseUntil < {:now})"
    ).bind({
      e: "租约过期回收（上次执行者未完成）",
      n: now, id: jobId, now,
    }).execute();
    return e.json(200, { ok: true, action: r.rowsAffected() === 1 ? "pending" : null });
  } catch (err) {
    console.log("[workerjobs] reclaim-one 异常: " + err);
    return e.json(500, { ok: false, error: "回收过期任务失败" });
  }
});
