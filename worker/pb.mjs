/**
 * M1-d worker —— PocketBase 通道（登录、领取任务、续租、结算、回收）
 *
 * 容器使用 processing_workers 的专用身份；本地 E2E 可显式指定测试库超管。
 *
 * 2026-12-06（P2 第三批）：领取/续租/结算/回收全部走 workerjobs.pb.js 的原子路由——
 * PocketBase 的规则更新只能按 id 做，没有条件写，旧实现"先查再 PATCH"存在并发窗口。
 * 现在的约定：
 *   - claim   ：条件 UPDATE status='pending'，rowsAffected=1 才算抢到；
 *   - heartbeat：只有 leaseOwner 本人且 running 才续租，失败即"租约已失效"；
 *   - settle  ：按 leaseOwner + running 结算；失败未达 attempts 上限回 pending，达到则 failed 终态；
 *   - reclaim ：只回收**租约过期**的 running，分页循环到取空（不再无脑抢别人的任务）。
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
    // token 过期（超管默认 112min）→ 重登一次再试；仍失败就上抛让主循环记 failed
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
   * 启动自愈：只回收**租约已过期**的 running（旧实现把所有 running 抢回 pending，
   * 多实例下会把别人正在跑的任务抢走）。列表按页拉取（每页 200），逐条走
   * reclaim-one 的条件更新——不再有"只处理前 50 条"的限制。
   */
  async reclaimStale() {
    let reclaimed = 0;
    let failed = 0;
    for (let pass = 0; pass < 50; pass++) {
      const list = await this.#list('status = "running"', "created", 200);
      const now = new Date().toISOString().replace("T", " ");
      const stale = list.filter((job) => {
        const until = String(job.leaseUntil || "");
        return !until || until < now;
      });
      if (!stale.length) break;
      let acted = 0;
      for (const job of stale) {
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

  /** 原子领取最早的一条 pending；没有可领的返回 null */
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

  /** 心跳续租（可选带 stage）；返回 false = 租约已失效 */
  async heartbeat(id, stage) {
    const payload = { jobId: id, workerId: this.workerId, leaseMs: this.leaseMs };
    if (stage) payload.stage = stage;
    const r = await this.#post("/api/lemo/worker/jobs/heartbeat", payload);
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`续租失败 status=${r.status}`);
    return true;
  }

  /** 加工进度（同时续租）：租约失效时上抛，调用方按失败处理 */
  async setStage(id, stage) {
    const ok = await this.heartbeat(id, stage);
    if (!ok) throw new Error("租约已失效（任务被回收或已被其他实例接管）");
  }

  /** 维护类写库（清扫 / 回填）——不是运行中任务，仍走普通 PATCH */
  async markStage(id, stage) {
    const r = await this.#req(`/api/collections/upload_jobs/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ stage }),
    });
    if (!r.ok) throw new Error(`更新任务阶段失败 status=${r.status}`);
  }

  async succeed(id, patch) {
    const r = await this.#post("/api/lemo/worker/jobs/settle", {
      jobId: id,
      workerId: this.workerId,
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

  async fail(id, message) {
    const r = await this.#post("/api/lemo/worker/jobs/settle", {
      jobId: id,
      workerId: this.workerId,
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
      // 404/400 常见于"这批迁移还没应用到当前这个库"（compose 卷 vs pb_data 是两个库）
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
    // 上传票据 15 分钟、绑定窗口 1 小时。隔日清理给在途传输留出余量。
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

  /** 存量分件数回填候选：succeeded 且有产物键但 pieces=0（本批前的老任务） */
  async listSucceededNoPieces(limit = 1) {
    return this.#list(`status = "succeeded" && outputKey != "" && pieces = 0`, "created", limit);
  }

  /** 回填只写 pieces（worker 只写 upload_jobs 教义）；钩子职责六复制到 mod_parts */
  async setPieces(id, pieces) {
    await this.#req(`/api/collections/upload_jobs/records/${id}`, { method: "PATCH", body: JSON.stringify({ pieces }) });
  }
}
