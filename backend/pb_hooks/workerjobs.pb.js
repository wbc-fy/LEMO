/// <reference path="../pb_data/types.d.ts" />
/**
 * Worker 任务可靠性路由（2026-12-06，P2 第三批；三次复审修订）。
 *
 * 为什么不是 worker 直接 PATCH upload_jobs：PocketBase 规则更新只能按 id，没有
 * "WHERE status='pending'" 条件写；这里用 e.app.db() 条件更新 + rowsAffected 把
 * 领取/续租/结算/回收变成原子操作。鉴权 = processing_workers 身份（或超管运维）。
 *
 * 租约模型：
 *   - claim 生成**独立 leaseToken**（不只靠 workerId）：同 id 重新领取会换新 token，
 *     旧执行批次的续租/结算一律被拒（防止旧批次污染新租约）；
 *   - heartbeat / settle 的原子条件都包含 leaseToken 且**租约未过期**；
 *   - reclaim-one 只处理"租约已过期"的 running，未过期不碰。
 * 重试预算：attempts 是历史累计；retryBase 是"本轮预算起点"（管理员手动重试会把它
 *   推到当前 attempts）。预算 = attempts - retryBase，达到 maxAttempts 落 failed 终态。
 * 成功回写：在**同一个 runInTransaction** 里完成两件事——条件 SQL 抢终态，以及直接写
 *   mod_parts.processedKey/pieceCount（作者 + 源文件匹配保护）。不依赖 Record 钩子
 *   （裸 SQL 不触发），同步失败即整体回滚，不会出现"任务成功但产物键没写"的半套状态。
 *   STL 的合法成功契约 = stage='skipped' + outputKey='' + pieces=1（必须满足三者）；
 *   GLB 必须给 outputKey，且不允许用 skipped 绕过。
 *
 * 查询纪律：事务内的"作品是否存在"用 findRecordsByFilter（查无=空数组），
 *   与 findRecordById（查无也 throw）区分——作品不存在可正常结算，数据库异常必须回滚。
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
    const wantId = String(body.jobId || "").trim(); // 可选：运维/测试指定领取某条
    const leaseMs = Math.max(5000, parseInt(body.leaseMs, 10) || 60000);
    const maxAttempts = Math.max(1, parseInt(body.maxAttempts, 10) || 3);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString().replace("T", " ");
    const until = new Date(nowMs + leaseMs).toISOString().replace("T", " ");

    for (let round = 0; round < 5; round++) {
      let rows = [];
      try {
        if (wantId) {
          const one = e.app.findRecordById("upload_jobs", wantId);
          rows = one && one.getString("status") === "pending" ? [one] : [];
        } else {
          rows = e.app.findRecordsByFilter("upload_jobs", "status = 'pending'", "created", 1, 0);
        }
      } catch (err) { rows = []; }
      if (!rows.length) return e.json(200, { ok: true, job: null });

      const cand = rows[0];
      const attempts = cand.getInt("attempts");
      const budget = attempts - cand.getInt("retryBase");
      if (budget >= maxAttempts) {
        e.app.db().newQuery(
          "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
          "WHERE id = {:id} AND status = 'pending'"
        ).bind({
          e: "本轮重试次数用尽（" + attempts + "/" + (cand.getInt("retryBase") + maxAttempts) + "）",
          n: now,
          id: String(cand.id),
        }).execute();
        continue;
      }

      const token = $security.randomString(24);
      const claimed = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'running', stage = 'download', " +
        "attempts = COALESCE(attempts, 0) + 1, leaseOwner = {:w}, leaseToken = {:t}, leaseUntil = {:u}, error = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'pending'"
      ).bind({ w: workerId, t: token, u: until, n: now, id: String(cand.id) }).execute();

      if (claimed.rowsAffected() === 1) {
        const rec = e.app.findRecordById("upload_jobs", String(cand.id));
        return e.json(200, { ok: true, job: rec.publicExport() });
      }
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
    const token = String(body.leaseToken || "").trim();
    if (!jobId || !workerId || !token) return e.json(400, { ok: false, error: "缺少 jobId/workerId/leaseToken" });
    const leaseMs = Math.max(5000, parseInt(body.leaseMs, 10) || 60000);
    const stage = String(body.stage || "");
    const now = new Date().toISOString().replace("T", " ");
    const until = new Date(Date.now() + leaseMs).toISOString().replace("T", " ");

    /* 租约过期后不再续命：必须由回收路径重新发放 token，旧批次自然失效。
       空租约同样视为失效；条件与 bind 的键必须一致（这里是 {:n}）。 */
    const expiredClause = " AND leaseUntil != '' AND leaseUntil >= {:n}";
    const result = stage
      ? e.app.db().newQuery(
          "UPDATE upload_jobs SET leaseUntil = {:u}, stage = {:s}, updated = {:n} " +
          "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w} AND leaseToken = {:t}" + expiredClause
        ).bind({ u: until, s: stage, n: now, id: jobId, w: workerId, t: token }).execute()
      : e.app.db().newQuery(
          "UPDATE upload_jobs SET leaseUntil = {:u}, updated = {:n} " +
          "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w} AND leaseToken = {:t}" + expiredClause
        ).bind({ u: until, n: now, id: jobId, w: workerId, t: token }).execute();

    if (result.rowsAffected() === 0) {
      return e.json(409, { ok: false, code: "lost_lease", error: "租约已失效（过期/被回收/已换执行批次）" });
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
    const token = String(body.leaseToken || "").trim();
    const status = String(body.status || "");
    if (!jobId || !workerId || !token) return e.json(400, { ok: false, error: "缺少 jobId/workerId/leaseToken" });
    if (status !== "succeeded" && status !== "failed") {
      return e.json(400, { ok: false, error: "status 只支持 succeeded/failed" });
    }
    const maxAttempts = Math.max(1, parseInt(body.maxAttempts, 10) || 3);
    const now = new Date().toISOString().replace("T", " ");

    let job = null;
    try { job = e.app.findRecordById("upload_jobs", jobId); } catch (err) { job = null; }
    if (!job) return e.json(404, { ok: false, error: "任务不存在" });
    if (job.getString("status") !== "running" ||
        job.getString("leaseOwner") !== workerId ||
        job.getString("leaseToken") !== token) {
      return e.json(409, { ok: false, code: "lost_lease", error: "租约已失效，结算被拒绝" });
    }
    const leaseUntil = job.getString("leaseUntil") || "";
    if (leaseUntil && leaseUntil < now) {
      return e.json(409, { ok: false, code: "lost_lease", error: "租约已过期，结算被拒绝" });
    }

    if (status === "succeeded") {
      const stage = String(body.stage || "verify");
      const outputKey = String(body.outputKey || "");
      const pieces = parseInt(body.pieces, 10) || 0;
      const inputKey = job.getString("inputKey") || "";
      const isStl = /\.stl$/i.test(inputKey);
      /* STL：只有 .stl 源文件允许 stage=skipped，且必须是"无产物键 + pieces=1"的约定形态；
         GLB 不可用 skipped 绕过产物键要求。 */
      if (stage === "skipped") {
        if (!isStl) return e.json(400, { ok: false, error: "只有 STL 可以跳过加工" });
        if (outputKey) return e.json(400, { ok: false, error: "skipped 不得带产物键" });
        if (pieces !== 1) return e.json(400, { ok: false, error: "skipped 的 STL 分件数必须为 1" });
      } else if (!outputKey) {
        return e.json(400, { ok: false, error: "缺少 outputKey" });
      }

      /* 终态 + mod_parts 产物同步放在同一事务：要么都成功，要么都回滚（不再只记日志） */
      let lost = false;
      try {
        e.app.runInTransaction((tx) => {
          const updated = tx.db().newQuery(
            "UPDATE upload_jobs SET status = 'succeeded', stage = {:st}, outputKey = {:ok}, " +
            "originalBytes = {:ob}, optimizedBytes = {:op}, pieces = {:p}, error = '', " +
            "leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
            "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w} AND leaseToken = {:t} " +
            "AND leaseUntil != '' AND leaseUntil >= {:n}"
          ).bind({
            st: stage, ok: outputKey,
            ob: parseInt(body.originalBytes, 10) || 0,
            op: parseInt(body.optimizedBytes, 10) || 0,
            p: pieces,
            n: now, id: jobId, w: workerId, t: token,
          }).execute();
          if (updated.rowsAffected() !== 1) {
            lost = true;
            throw new Error("LOST_LEASE");
          }
          /* 测试专用故障注入：验证"产物同步失败 → 任务与同步整体回滚" */
          if ($os.getenv("LEMO_FAULT_WORKER_SETTLE") === "modparts") {
            throw new Error("fault injected: mod_parts sync");
          }
          /* 查询用 findRecordsByFilter（查无 = 空数组），与 findRecordById（查无也 throw）
             区分开：作品确实不存在 → 正常结算；数据库查询异常 → 冒泡出事务整体回滚。 */
          const pid = job.getString("partId");
          if (!pid) return;
          let rows = [];
          try {
            rows = tx.findRecordsByFilter("mod_parts", "id = {:id}", "", 1, 0, { id: pid });
          } catch (err) {
            throw new Error("mod_parts 查询异常: " + err);
          }
          const part = rows && rows.length ? rows[0] : null;
          if (!part) return; // 作品确实不存在：任务照常成功，不做同步
          /* 作者 + 源文件匹配保护：不匹配就不同步（任务本身照常成功） */
          if (part.getString("authorId") !== job.getString("ownerId") ||
              part.getString("glbKey") !== inputKey) return;
          let changed = false;
          if (outputKey && part.getString("processedKey") !== outputKey) {
            part.set("processedKey", outputKey);
            changed = true;
          }
          if (pieces > 0 && part.getInt("pieceCount") !== pieces) {
            part.set("pieceCount", pieces);
            changed = true;
          }
          // 租约和父记录已验证，文件指纹与加工结果一并提交。
          if (body.sourceSha || body.sourceTag || part.getString("rightsReview")==="checking")
            changed = require(__hooks+"/_rightsCases.js").fingerprint(tx,part,body,isStl) || changed;
          if (changed) tx.save(part);
        });
      } catch (err) {
        if (lost) return e.json(409, { ok: false, code: "lost_lease" });
        console.log("[workerjobs] 成功结算/产物同步失败（事务已回滚）: " + err);
        return e.json(500, { ok: false, error: "结算失败" });
      }
      return e.json(200, { ok: true, retry: false });
    }

    const attempts = job.getInt("attempts");
    const budget = attempts - job.getInt("retryBase");
    const message = String(body.error || "加工失败").slice(0, 500);
    if (budget < maxAttempts) {
      const retried = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'pending', stage = 'download', error = {:e}, " +
        "leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w} AND leaseToken = {:t} " +
        "AND leaseUntil != '' AND leaseUntil >= {:n}"
      ).bind({ e: message + "（本轮 " + budget + "/" + maxAttempts + "，将自动重试）", n: now, id: jobId, w: workerId, t: token }).execute();
      if (retried.rowsAffected() === 0) return e.json(409, { ok: false, code: "lost_lease" });
      return e.json(200, { ok: true, retry: true });
    }
    const failed = e.app.db().newQuery(
      "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
      "WHERE id = {:id} AND status = 'running' AND leaseOwner = {:w} AND leaseToken = {:t} " +
      "AND leaseUntil != '' AND leaseUntil >= {:n}"
    ).bind({ e: message, n: now, id: jobId, w: workerId, t: token }).execute();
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
    const budget = attempts - job.getInt("retryBase");
    if (budget >= maxAttempts) {
      const r = e.app.db().newQuery(
        "UPDATE upload_jobs SET status = 'failed', error = {:e}, leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
        "WHERE id = {:id} AND status = 'running' AND (leaseUntil = '' OR leaseUntil < {:now})"
      ).bind({
        e: "租约过期且本轮重试次数用尽（" + attempts + "/" + (job.getInt("retryBase") + maxAttempts) + "）",
        n: now, id: jobId, now,
      }).execute();
      return e.json(200, { ok: true, action: r.rowsAffected() === 1 ? "failed" : null });
    }
    const r = e.app.db().newQuery(
      "UPDATE upload_jobs SET status = 'pending', stage = 'download', error = {:e}, " +
      "leaseOwner = '', leaseToken = '', leaseUntil = '', updated = {:n} " +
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
