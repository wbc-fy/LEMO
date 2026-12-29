/**
 * M1-d worker —— PocketBase 通道（登录、领取任务、续租、结算、回收）
 *
 * 容器使用 processing_workers 的专用身份；本地 E2E 可显式指定测试库超管。
 *
 * 2026-12-06（P2 第三批）：领取/续租/结算/回收全部走 workerjobs.pb.js 的原子路由。
 * 每次 claim 生成独立 leaseToken；续租/结算都要求 (workerId, leaseToken, 未过期) 三要素，
 * 旧执行批次无法污染新租约。回收只处理租约已过期的 running，并按过期条件直接筛选分页。
 */

const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 3;

export class Pb {
  constructor({
    baseUrl,
    identity,
    password,
    collection = "processing_workers",
    workerId = "",
    leaseMs = 0,
    maxAttempts = 0,
  }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.identity = identity;
    this.password = password;
    this.collection = collection;
    this.token = null;
    this.workerId = workerId || `worker-${process.pid}`;
    this.leaseMs = Math.max(5000, Number(leaseMs) || DEFAULT_LEASE_MS);
    this.maxAttempts = Math.max(1, Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS);
  }

  async #login() {
    const r = await fetch(`${this.baseUrl}/api/collections/${this.collection}/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: this.identity, password: this.password }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`PB 加工身份登录失败 status=${r.status}`);
    this.token = (await r.json()).token;
  }

  async #req(path, init = {}) {
    if (!this.token) await this.#login();
    const call = () =>
      fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}`, ...(init.headers || {}) },
        signal: init.signal ?? AbortSignal.timeout(15000),
      });
    let r = await call();
    if (r.status === 401) {
      await this.#login();
      r = await call();
    }
    return r;
  }

  async #post(path, body) {
    return this.#req(path, { method: "POST", body: JSON.stringify(body) });
  }

  /**
   * 启动/周期自愈：只回收**租约已过期**的 running。filter 直接筛过期任务（不再"拉
   * running 再在本地过滤"，避免 >200 条时漏掉后面的过期行），逐条 reclaim-one 条件更新。
   */
  async reclaimStale() {
    let reclaimed = 0;
    let failed = 0;
    for (let pass = 0; pass < 50; pass++) {
      const now = new Date().toISOString().replace("T", " ");
      const filter = `status = "running" && (leaseUntil = "" || leaseUntil < "${now}")`;
      const list = await this.#list(filter, "created", 200);
      if (!list.length) break;
      let acted = 0;
      for (const job of list) {
        const r = await this.#post("/api/lemo/worker/jobs/reclaim-one", {
          jobId: job.id,
          maxAttempts: this.maxAttempts,
        });
        if (!r.ok) continue;
        const body = await r.json().catch(() => null);
        if (body?.action === "pending") { reclaimed += 1; acted += 1; }
        else if (body?.action === "failed") { failed += 1; acted += 1; }
      }
      if (!acted) break;
    }
    return { reclaimed, failed };
  }

  /** 原子领取最早的一条 pending；返回带 leaseToken 的任务行 */
  async claimNext() {
    const r = await this.#post("/api/lemo/worker/jobs/claim", {
      workerId: this.workerId,
      leaseMs: this.leaseMs,
      maxAttempts: this.maxAttempts,
    });
    if (!r.ok) throw new Error(`领取任务失败 status=${r.status}`);
    const body = await r.json();
    return body && body.job ? body.job : null;
  }

  /** 心跳续租（可选带 stage）；false = 租约已失效/已过期 */
  async heartbeat(id, leaseToken, stage) {
    const payload = { jobId: id, workerId: this.workerId, leaseToken, leaseMs: this.leaseMs };
    if (stage) payload.stage = stage;
    const r = await this.#post("/api/lemo/worker/jobs/heartbeat", payload);
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`续租失败 status=${r.status}`);
    return true;
  }

  /** 租约有效性断言（产物写入前用）：false = 已失去租约，应停止副作用 */
  async assertLease(id, leaseToken) {
    return this.heartbeat(id, leaseToken);
  }

  /** 加工进度（同时续租）：租约失效时上抛，调用方按失败处理 */
  async setStage(id, stage, leaseToken) {
    const ok = await this.heartbeat(id, leaseToken, stage);
    if (!ok) throw new Error("租约已失效（任务被回收或已换执行批次）");
  }

  /** 维护类写库（清扫 / 回填）——不是运行中任务，仍走普通 PATCH */
  async markStage(id, stage) {
    const r = await this.#req(`/api/collections/upload_jobs/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ stage }),
    });
    if (!r.ok) throw new Error(`更新任务阶段失败 status=${r.status}`);
  }

  async succeed(id, patch, leaseToken) {
    const r = await this.#post("/api/lemo/worker/jobs/settle", {
      jobId: id,
      workerId: this.workerId,
      leaseToken,
      status: "succeeded",
      maxAttempts: this.maxAttempts,
      ...patch,
    });
    if (r.status === 409) {
      console.log(`[pb] 结算被拒（租约已失效）: ${id}`);
      return false;
    }
    if (!r.ok) throw new Error(`回写 succeeded 失败 status=${r.status}`);
    return true;
  }

  async fail(id, message, leaseToken) {
    const r = await this.#post("/api/lemo/worker/jobs/settle", {
      jobId: id,
      workerId: this.workerId,
      leaseToken,
      status: "failed",
      maxAttempts: this.maxAttempts,
      error: String(message).slice(0, 500),
    });
    if (r.status === 409) {
      console.log(`[pb] 失败回写被拒（租约已失效）: ${id}`);
      return { retry: false, lost: true };
    }
    if (!r.ok) {
      console.log(`[pb] 回写 failed 也失败了 status=${r.status}`);
      return { retry: false, lost: false };
    }
    const body = await r.json().catch(() => null);
    return { retry: body?.retry === true, lost: false };
  }

  async #list(filter, sort = "created", limit = 50) {
    const url = `/api/collections/upload_jobs/records?perPage=${limit}&sort=${sort}&filter=${encodeURIComponent(filter)}`;
    const r = await this.#req(url);
    if (!r.ok) {
      throw new Error(`拉 upload_jobs 失败 status=${r.status}（集合是否已应用迁移 1793770000？）`);
    }
    return (await r.json()).items || [];
  }

  /** 父行删除或换源满保留期后，按实际退役时间取候选。 */
  async listStaleJobs(cutoff, limit = 200) {
    return this.#list(`partDeletedAt != "" && partDeletedAt < "${cutoff}" && stage != "swept"`, "partDeletedAt,id", limit);
  }

  /** 改件行是否还在（撤稿/下架=还在，不碰字节；删行=不在，进清扫） */
  async assetReferenced(jobId) {
    const r = await this.#req(`/api/lemo/worker/asset-reference?jobId=${encodeURIComponent(jobId)}`);
    if (!r.ok) throw new Error(`无法确认改件是否存在 status=${r.status}`);
    const { referenced } = await r.json();
    if (typeof referenced !== "boolean") throw new Error("无法确认文件引用状态");
    return referenced;
  }

  async expiredReservations() {
    const cutoff = new Date(Date.now() - 86400000).toISOString().replace("T", " ");
    const filter = encodeURIComponent(`consumed = false && created < "${cutoff}"`);
    const r = await this.#req(`/api/collections/upload_reservations/records?perPage=200&sort=created,id&filter=${filter}`);
    if (!r.ok) throw new Error(`无法读取过期上传登记 status=${r.status}`);
    return (await r.json()).items;
  }

  async releaseReservation(id) {
    const r = await this.#req(`/api/collections/upload_reservations/records/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!r.ok && r.status !== 404) throw new Error(`释放上传登记失败 status=${r.status}`);
  }

  /**
   * 孤儿巡检用的**完整只读快照**：分页读全两组正式引用 + 在途租约。
   *
   * 契约：{ complete: true, outputKeys, processedKeys, inflightTokens, totalItems: { jobs, parts } }
   * 读取纪律：
   *   - 每页校验响应形状（items 数组、totalItems/totalPages 数字），字段类型不对直接抛错；
   *   - 读完必须 items.length === totalItems，否则判"分页不完整"并抛错（不把残缺当空集）；
   *   - 403 视为"无读取权限"，不降级成空引用。
   */
  async orphanSnapshot() {
    const fetchAll = async (collection, fields, pick, extra) => {
      const rows = [];
      let total = 0;
      let page = 1;
      for (;;) {
        const r = await this.#req(
          `/api/collections/${collection}/records?perPage=200&page=${page}&fields=${encodeURIComponent(fields)}`
        );
        if (r.status === 403) throw new Error(`孤儿快照无读取权限：${collection}`);
        if (!r.ok) throw new Error(`孤儿快照读取 ${collection} 失败 status=${r.status}`);
        let body = null;
        try { body = await r.json(); } catch (err) { throw new Error(`孤儿快照 ${collection} 响应不是 JSON`); }
        if (!body || !Array.isArray(body.items)) throw new Error(`孤儿快照 ${collection} 响应缺 items 数组`);
        const t = Number(body.totalItems);
        if (!Number.isFinite(t)) throw new Error(`孤儿快照 ${collection} 缺 totalItems`);
        total = t;
        const pages = Number(body.totalPages);
        for (const row of body.items) {
          if (!row || typeof row !== "object") throw new Error(`孤儿快照 ${collection} 行格式异常`);
          if (typeof row.id !== "string" || !row.id) throw new Error(`孤儿快照 ${collection} 行缺 id`);
          rows.push(pick(row));
        }
        if (page >= (Number.isFinite(pages) ? pages : 1)) break;
        page += 1;
      }
      if (rows.length !== total) {
        throw new Error(`孤儿快照分页不完整：${collection} ${rows.length}/${total}`);
      }
      return extra(rows, total);
    };

    const jobs = await fetchAll(
      "upload_jobs",
      "id,status,leaseToken,leaseUntil,outputKey",
      (row) => {
        const out = row.outputKey;
        if (out !== undefined && out !== null && typeof out !== "string") throw new Error("outputKey 类型非法");
        const token = row.leaseToken;
        if (token !== undefined && token !== null && typeof token !== "string") throw new Error("leaseToken 类型非法");
        const until = row.leaseUntil;
        if (until !== undefined && until !== null && typeof until !== "string") throw new Error("leaseUntil 类型非法");
        if (row.status !== undefined && row.status !== null && typeof row.status !== "string") throw new Error("status 类型非法");
        return { status: row.status || "", token: token || "", until: until || "", output: out || "" };
      },
      (rows, total) => {
        const now = Date.now();
        const outputKeys = rows.map((r) => r.output).filter(Boolean);
        const inflightTokens = rows
          .filter((r) => {
            if (r.status !== "running" && r.status !== "pending") return false;
            const ms = r.until ? Date.parse(String(r.until).replace(" ", "T")) : NaN;
            return !Number.isFinite(ms) || ms > now;
          })
          .map((r) => r.token)
          .filter(Boolean);
        return { outputKeys, inflightTokens, total };
      }
    );

    const parts = await fetchAll(
      "mod_parts",
      "id,processedKey",
      (row) => {
        const key = row.processedKey;
        if (key !== undefined && key !== null && typeof key !== "string") throw new Error("processedKey 类型非法");
        return { key: key || "" };
      },
      (rows, total) => ({ processedKeys: rows.map((r) => r.key).filter(Boolean), total })
    );

    return {
      complete: true,
      outputKeys: jobs.outputKeys,
      processedKeys: parts.processedKeys,
      inflightTokens: jobs.inflightTokens,
      totalItems: { jobs: jobs.total, parts: parts.total },
    };
  }

  /** 存量分件数回填候选：succeeded 且有产物键但 pieces=0（本批前的老任务） */
  async listSucceededNoPieces(limit = 1) {
    return this.#list(`status = "succeeded" && outputKey != "" && pieces = 0`, "created", limit);
  }

  /** 回填只写 pieces（worker 只写 upload_jobs 教义）；钩子职责六复制到 mod_parts */
  async setPieces(id, pieces) {
    await this.#req(`/api/collections/upload_jobs/records/${id}`, { method: "PATCH", body: JSON.stringify({ pieces }) });
  }
}
