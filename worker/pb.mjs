/**
 * M1-d worker —— PocketBase 通道（登录、领取任务、回写状态）
 *
 * 身份：用 compose 里已有的超管凭据（SUPERUSER_EMAIL/SUPERUSER_PASSWORD），**不新增密钥**。
 * 代价要写明：worker 拿的是全库管理权。升级路径 = 在 _superusers 里单开一个只给 worker
 * 用的账号，出事可单独吊销（upload_jobs 的写规则是 null=仅超管，没有第三种可选，
 * 除非给 worker 建专用集合规则——那比开一个超管记录更重）。
 *
 * 领取不是原子 CAS：**前提是只跑一个 worker**。第二只 worker 上线前必须改成
 * 「条件更新 + 看影响行数」的原子领取（1793770000 迁移注释里同一条留痕）。
 */

export class Pb {
  constructor({ baseUrl, identity, password }) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.identity = identity;
    this.password = password;
    this.token = null;
  }

  async #login() {
    const r = await fetch(`${this.baseUrl}/api/collections/_superusers/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: this.identity, password: this.password }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`PB 超管登录失败 status=${r.status}`);
    this.token = (await r.json()).token;
  }

  async #req(path, init = {}) {
    if (!this.token) await this.#login();
    const call = () =>
      fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}`, ...(init.headers || {}) },
        signal: AbortSignal.timeout(init.signal ? undefined : 15000),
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
    await this.#req(`/api/collections/upload_jobs/records/${id}`, { method: "PATCH", body: JSON.stringify({ stage }) });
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

  /** M1-h 清扫：拉 updated 早于 cutoff 的任务行（updated=最后写时刻 ≈ 删行时刻的上界；
   *  格式对齐 PB autodate 存储形 "YYYY-MM-DD HH:MM:SS.mmmZ"，字符串比较才成立） */
  async listStaleJobs(cutoff, limit = 200) {
    return this.#list(`updated < "${cutoff}"`, "updated", limit);
  }

  /** 改件行是否还在（撤稿/下架=还在，不碰字节；删行=不在，进清扫） */
  async partExists(id) {
    const r = await this.#req(`/api/collections/mod_parts/records/${encodeURIComponent(id)}`);
    return r.ok;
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
