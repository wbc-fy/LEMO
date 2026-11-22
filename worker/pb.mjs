/**
 * M1-d worker —— PocketBase 通道（登录、领取任务、回写状态）
 *
 * 容器使用 processing_workers 的专用身份；本地 E2E 可显式指定测试库超管。
 *
 * 领取不是原子 CAS：**前提是只跑一个 worker**。第二只 worker 上线前必须改成
 * 「条件更新 + 看影响行数」的原子领取（1793770000 迁移注释里同一条留痕）。
 */

export class Pb {
  constructor({ baseUrl, identity, password, collection = "processing_workers" }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.identity = identity;
    this.password = password;
    this.collection = collection;
    this.token = null;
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

  /** 启动自愈：把上次崩溃留下的 running 行退回 pending（否则一条任务会永远卡在跑动中） */
  async reclaimStale() {
    const list = await this.#list(`status = "running"`);
    let n = 0;
    for (const job of list) {
      const attempts = Number(job.attempts || 0) + 1;
      const r = await this.#req(`/api/collections/upload_jobs/records/${job.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "pending", stage: "download", attempts, error: "worker 重启时回收（上次未跑完）" }),
      });
      if (r.ok) n++;
    }
    return n;
  }

  /** 领取最早的一条 pending（FIFO：先投稿的设计师先被处理） */
  async claimNext() {
    const list = await this.#list(`status = "pending"`, "created", 1);
    if (!list.length) return null;
    const r = await this.#req(`/api/collections/upload_jobs/records/${list[0].id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "running", stage: "download", attempts: Number(list[0].attempts || 0) + 1 }),
    });
    if (!r.ok) return null; // 领取失败（并发或规则）= 这轮放弃
    return r.json();
  }

  /** 进度回写（stage 只给用户看，不参与领取） */
  async setStage(id, stage) {
    const r = await this.#req(`/api/collections/upload_jobs/records/${id}`, { method: "PATCH", body: JSON.stringify({ stage }) });
    if (!r.ok) throw new Error(`更新任务阶段失败 status=${r.status}`);
  }

  async succeed(id, patch) {
    const r = await this.#req(`/api/collections/upload_jobs/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "succeeded", stage: "verify", ...patch }),
    });
    if (!r.ok) throw new Error(`回写 succeeded 失败 status=${r.status}`);
  }

  async fail(id, message) {
    const r = await this.#req(`/api/collections/upload_jobs/records/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "failed", error: String(message).slice(0, 500) }),
    });
    if (!r.ok) console.log(`[pb] 回写 failed 也失败了 status=${r.status}`);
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
