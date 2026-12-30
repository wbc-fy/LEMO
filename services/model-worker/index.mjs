/**
 * ============================================================
 * 乐模 LEMO —— 改件加工 worker 主循环（M1-d）
 * ============================================================
 * 一条任务的生命周期：pending →（领取）running → 逐 stage 回写 → succeeded / failed。
 * **串行，一次一件**：2C2G 上并行只会让 OOM 提前发生，而 DRACO 单件实测 132ms 量级，
 * 排队完全来得及（4.35MB 件全程 <1s）。
 *
 * 只写 upload_jobs，**不碰 mod_parts**：加工产物键落在任务的 outputKey 上，
 * 播放端（M1-f）按 partId 取最新一条 succeeded 的任务来选文件。这样 worker 不需要
 * 改业务行的权限，设计师的草稿也不会被后台进程动到。
 *
 * 崩溃自愈：启动时把上次留下的 running 退回 pending（attempts+1），否则一条任务会
 * 永远卡在"跑动中"、UI 上显示"处理中"转圈到天荒地老。
 *
 * 失败不重试自动循环：failed 就停住等人看 error 字段——重试策略（几次、退避多久、
 * 哪些错误可重试）现在定没有依据，等真出现失败样本再说。
 *
 * R-16 跟进（2026-12-07 晚）：**单件加工搬进独立子进程**（worker/task-runner.mjs +
 * worker/task-child.mjs）。上一轮的 `withTimeout` 只是 `Promise.race`，救不了同步死循环
 * / 解码卡死；现在父进程到点 `kill("SIGKILL")` 并**等 exit 确认**后才回写失败、才领下一件。
 * 租约（leaseToken/leaseUntil）与版本化产物键（*.processed.v1.glb）语义**未改动**。
 */
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { planOrphanSweep, summarizeKept, ORPHAN_RETENTION_DAYS } from "./orphans.mjs";
import { hostname } from "node:os";

import { Pb } from "./pb.mjs";
import { makeIO, processGlb, countPieces, PIPELINE_VERSION } from "./process.mjs";
import { makeModelTransport } from "./transport-private.mjs";
import { resolveWorkerLimits, inspectGlb, assertWithinLimits, withTimeout, estimateStlTriangles } from "./limits.mjs";
import { runTaskInChild } from "./task-runner.mjs";

const IDLE_MS = 30_000;
/** 单件硬上限（体积/三角面/网格/顶点/图元/节点/accessor/纹理/STL/硬超时）全部在 ./limits.mjs。
 *  - 体积上限默认仍是 32MB（与 src/lib/config.ts 的 modGlbConfig.maxBytes 同值，两处同步），
 *    只是改为可用 LEMO_WORKER_MAX_GLB_BYTES 配置；
 *  - ⚠ 这里才是**真闸门**：签发侧校验的是客户端自报的 size，预签名 PUT 限制不了对象
 *    实际大小，所以桶里可能躺着超限件——只能在取字节之前用 head 拦（见 runOnce）；
 *  - 三角面/网格/顶点/图元/节点/accessor/纹理都在**解码前**只读 GLB 头统计：
 *    draco 能把几千万面压进 5MB，单看字节数拦不住。
 *  - R-16 跟进：executor 默认「注入了 io 就走同进程（离线测试/本地自检兼容），否则走子进程」；
 *    生产 boot 显式传 executor:"child"，不依赖这个兜底。 */

const log = (obj) => console.log(JSON.stringify({ at: new Date().toISOString(), ...obj }));

/**
 * 跑一件；没有可领的就返回 null。
 *
 * R-16 加固（2026-12-07）：整段（head → get → 复杂度闸门 → processGlb → put → settle）
 * 有**单件总预算**；任一阶段超时判失败并回写 error，**不再靠心跳无限续租占着 running**。
 *
 * R-16 跟进（2026-12-07 晚）：加工阶段交给独立子进程，超时 SIGKILL 且等 exit；
 * 网络/租约阶段仍用 withTimeout（它们的事件循环转得动，能被打断）。
 *
 * @param {{ pb: any, transport: any, io?: any,
 *   limits?: Record<string, number> | null, taskTimeoutMs?: number | null,
 *   executor?: "child" | "in-process" | null, childPath?: string | null,
 *   onEvent?: ((event: Record<string, unknown>) => void) | null }} args
 */
export async function runOnce(args) {
  const {
    pb,
    transport,
    io = null,
    limits = null,
    taskTimeoutMs = null,
    executor = null,
    childPath = null,
    onEvent = null,
  } = args;
  const cfg = limits || resolveWorkerLimits();
  const timeoutMs = Number(taskTimeoutMs) > 0 ? Number(taskTimeoutMs) : cfg.taskTimeoutMs;
  /* 执行器：生产 boot 显式传 "child"；离线测试/本地自检注入 io 时保持同进程（不改旧测试桩）。
     "注入了 io 就同进程"只是兼容兜底，**不是**生产默认——boot 绝不会漏传 executor。 */
  const mode = executor || (io ? "in-process" : "child");
  if (mode !== "child" && mode !== "in-process") {
    throw new Error(`未知执行器「${mode}」（只支持 child / in-process）——拒绝领取任务，避免占着租约空转`);
  }

  const job = await pb.claimNext();
  if (!job) return null;
  const t0 = Date.now();
  const deadline = t0 + timeoutMs;
  const leaseToken = String(job.leaseToken || "");
  const state = { timedOut: false };
  const emit = (event) => {
    try {
      log({ ...event, worker: pb.workerId });
    } catch {
      /* 日志失败不影响加工 */
    }
    try {
      if (typeof onEvent === "function") onEvent(event);
    } catch {
      /* 观测回调失败不影响加工 */
    }
  };
  emit({ ev: "claim", job: job.id, part: job.partId, transport: transport.name, executor: mode });
  /* 租约心跳：处理长任务时也要续租（stage 只在几个节点更新，不够）；
     租约丢了（heartbeat 409）就记日志——后续 setStage/settle 都会被 PB 拒绝，
     任务会由回收路径交给下一个实例，产物键是版本化确定值，重复加工不会写坏数据。
     ⚠ 心跳只是"活着"的信号，不是"有界"的保证：硬超时到点后本函数会立刻停表并回写失败。 */
  let leaseLost = false;
  const heartbeat = setInterval(() => {
    pb.heartbeat(job.id, leaseToken)
      .then((ok) => {
        if (!ok) {
          leaseLost = true;
          log({ ev: "lease-lost", job: job.id, worker: pb.workerId });
        }
      })
      .catch((err) => log({ ev: "heartbeat-fail", job: job.id, err: String(err).slice(0, 200) }));
  }, Math.max(2000, Math.floor((pb.leaseMs || 60000) / 3)));
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  /** 剩余预算：<=0 说明单件总预算已耗尽 → 直接按超时失败，不再发起新阶段 */
  const budgetOrThrow = (label) => {
    const left = deadline - Date.now();
    if (left <= 0) {
      state.timedOut = true;
      const err = new Error(`${label}超时（单件硬超时 ${timeoutMs}ms 已用尽，已放弃本次执行）`);
      err.name = "TaskTimeoutError";
      throw err;
    }
    return left;
  };
  /** 网络/租约阶段的有界调用：超时置 state.timedOut，写副作用前会复查 */
  const bounded = (promise, label) => {
    const left = budgetOrThrow(label);
    return withTimeout(promise, left, label, () => {
      state.timedOut = true;
    });
  };

  const attempt = async () => {
    // **先问体积，再取字节**：maxGlbBytes 的理由是内存账（常驻 68MB + 10.7× 输入），
    // 而签发侧只校验客户端自报的 size——预签名 PUT 限制不了对象实际大小（见
    // transport-oss.mjs head 的注释），所以桶里完全可能躺着一个远超上限的对象。
    // 等字节进了内存再判就不是闸门而是事故：超限件先把工作集顶上去，
    // 靠 mem_limit 把它 OOM 杀掉只是"崩得体面"，不是"拦得住"。
    const head = await bounded(transport.head(job.inputKey), "取件信息");
    if (!Number.isSafeInteger(head.size) || head.size <= 0) throw new Error("无法确认文件大小");
    if (head.size > cfg.maxGlbBytes) {
      throw new Error(
        `对象 ${Math.round(head.size / 1024 / 1024)}MB（${head.size} 字节）超上限 ` +
        `${Math.round(cfg.maxGlbBytes / 1024 / 1024)}MB（${cfg.maxGlbBytes} 字节）（下载前拦下，未占内存）`
      );
    }
    if (job.inputKey.toLowerCase().endsWith(".stl")) {
      // STL 按三角面数估算（二进制 STL：84 + 50×面数）。STL 不加工，但播放端直接吃面数。
      const estimated = estimateStlTriangles(head.size);
      if (estimated > cfg.maxStlTriangles) {
        throw new Error(
          `STL 估算三角面数 ${estimated} 超上限 ${cfg.maxStlTriangles}（拒绝加工：未下载即拦下，避免巨件进播放链路）`
        );
      }
      const stlSettled = await bounded(
        pb.succeed(job.id, { stage: "skipped", originalBytes: head.size, sourceTag: head.etag ?? "", outputKey: "", pieces: 1 }, leaseToken),
        "结算"
      );
      if (!stlSettled) return { id: job.id, ok: false, error: "租约已失效，STL 结算被拒" };
      return { id: job.id, ok: true };
    }
    await bounded(pb.setStage(job.id, "download", leaseToken), "回写阶段");
    const bytes = await bounded(transport.get(job.inputKey, head), "下载");
    // 兜底：transport 的 head 可能不可信（本地 transport 与真实字节同源，但多一道不吃亏）
    if (bytes.length > cfg.maxGlbBytes) {
      throw new Error(
        `输入 ${Math.round(bytes.length / 1024 / 1024)}MB（${bytes.length} 字节）超上限 ` +
        `${Math.round(cfg.maxGlbBytes / 1024 / 1024)}MB（${cfg.maxGlbBytes} 字节）`
      );
    }
    const sourceSha = createHash("sha256").update(bytes).digest("hex");
    /* 复杂度闸门：只读 GLB 头部 JSON 统计三角面/网格/顶点/图元/节点/accessor/纹理，**不解码 BIN**。
       任何读不懂的输入在这里 fail closed，绝不交给 draco/gltf-transform 赌它不 OOM。
       子进程里 task-child.mjs 会用同一份 limits 再闸一次（纵深防御）。 */
    const complexity = assertWithinLimits(inspectGlb(bytes), cfg);
    await bounded(pb.setStage(job.id, "optimize", leaseToken), "回写阶段");

    let res;
    if (mode === "child") {
      // 剩余预算交给子进程；runTaskInChild 只在确认子进程 exit 后才 reject（超时/崩溃皆然）
      const childBudget = budgetOrThrow("加工");
      res = await runTaskInChild({
        jobId: job.id,
        inputBytes: bytes,
        limits: cfg,
        timeoutMs: childBudget,
        childPath: childPath || undefined,
        onEvent: emit,
      });
    } else {
      res = await bounded(processGlb(io, bytes), "加工");
    }
    if (!res.bytes || res.bytes.length === 0) throw new Error("加工产物为空");

    // 版本进键名而不是加字段：将来换参数重跑时新旧产物天然并存；
    // 再叠加 leaseToken 做执行批次隔离——旧批次即使上传成功也覆盖不到新批次正式产物，
    // 其遗留对象由后续运维清理（见 CHANGELOG 技术债：孤儿产物清理）。
    const batchSuffix = leaseToken ? `-${leaseToken}` : "";
    const outKey = `${job.inputKey.replace(/\.glb$/i, "")}.processed.${PIPELINE_VERSION}${batchSuffix}.glb`;
    await bounded(pb.setStage(job.id, "upload", leaseToken), "回写阶段");
    /* 租约可能在长加工期间丢失：写入产物前再断言一次，隔离旧执行者的 OSS 副作用 */
    if (!(await bounded(pb.assertLease(job.id, leaseToken), "续租"))) {
      throw new Error("租约已失效（跳过产物写入）");
    }
    // 硬超时可能刚好在解码/上传之间落地：此时结算权已交给失败/回收路径，禁止再写副作用
    if (state.timedOut) throw new Error("任务已被判定超时（跳过产物写入）");
    await bounded(transport.put(outKey, res.bytes), "上传产物");

    if (state.timedOut) throw new Error("任务已被判定超时（跳过成功结算）");
    const settled = await bounded(
      pb.succeed(job.id, {
        outputKey: outKey,
        originalBytes: res.stats.inBytes, sourceSha,
        optimizedBytes: res.stats.outBytes,
        pieces: res.stats.pieces,
      }, leaseToken),
      "结算"
    );
    if (!settled) return { id: job.id, ok: false, error: "租约已失效，结算被拒" };
    log({
      ev: "done",
      job: job.id,
      ms: Date.now() - t0,
      inMB: +(res.stats.inBytes / 1048576).toFixed(2),
      outMB: +(res.stats.outBytes / 1048576).toFixed(2),
      pct: +((100 * res.stats.outBytes) / res.stats.inBytes).toFixed(1),
      meshes: res.stats.meshes,
      triangles: complexity.triangles,
      vertices: complexity.vertices,
      primitives: complexity.primitives,
      nodes: complexity.nodes,
      textures: complexity.images,
      executor: mode,
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
    });
    return { id: job.id, ok: true, stats: res.stats, complexity };
  };

  try {
    return await attempt();
  } catch (e) {
    const msg = e?.message || String(e);
    if (e?.name === "TaskTimeoutError") state.timedOut = true;
    /* 失败回写自己也可能失败（PB 瞬时不可用/租约已被回收换人）：只记日志，
       不把异常抛回 mainLoop——任务行状态留给租约过期后的回收路径，避免"一个坏任务带走整批"。
       ⚠ 走到这里时子进程（如果有）已确认退出：runTaskInChild 只在 exit/close 后 settle。 */
    let outcome = null;
    try {
      outcome = await pb.fail(job.id, msg, leaseToken);
    } catch (failErr) {
      log({ ev: "fail-write-fail", job: job.id, err: String(failErr).slice(0, 200) });
    }
    log({
      ev: state.timedOut ? "timeout" : "fail",
      job: job.id,
      ms: Date.now() - t0,
      timeoutMs,
      err: msg.slice(0, 300),
      retry: outcome?.retry === true,
      leaseLost,
      executor: mode,
    });
    return { id: job.id, ok: false, error: msg, timeout: state.timedOut };
  } finally {
    clearInterval(heartbeat);
  }
}

/**
 * 常驻循环。两个上界是给自检留的接缝，不是业务开关：
 *   maxJobs      —— 跑够几件就停（守护进程 = Infinity）
 *   maxIdlePasses —— 连续几轮"没活干"就停（守护进程 = Infinity，即永远轮询）
 * 没有 maxIdlePasses 时，"无任务"这条路径在测试里根本退不出来。
 */
/** M1-h 清扫（2026-11-11 王睿拍板：删行后原始件留 30 天）：
 *  条件 = 父行删除时间早于 30 天 **且** 改件行已不存在（撤稿/下架=行还在，不碰字节；
 *  删行才是终态）。删 inputKey + outputKey 两个对象，**任务行保留**（转化率分母教义，
 *  B7 同款）并盖 stage="swept" 防重复扫。404 视作已删（transport.del 幂等）。
 *  孤儿键（行还在但 glbKey 被 PATCH 换走的旧键）不在本 pass 范围——要键↔行对账，
 *  成本高，明写不做（CHANGELOG 同批未竟）。 */
export const SWEEP_RETENTION_DAYS = 30;
export const SWEEP_EVERY_MS = 24 * 3600 * 1000;
/** 常驻周期回收：快速重启时旧租约可能还没到期，启动回收会跳过，靠这个兜底 */
export const RECLAIM_EVERY_MS = 5 * 60 * 1000;

export async function sweepOnce({ pb, transport, retentionDays = SWEEP_RETENTION_DAYS, limit = 200 }) {
  const cutoff = new Date(Date.now() - retentionDays * 86400000).toISOString().replace("T", " ");
  const jobs = await pb.listStaleJobs(cutoff, limit);
  let swept = 0;
  for (const job of jobs) {
    if (String(job.stage || "") === "swept") continue;
    const pid = String(job.partId || "");
    if (!pid) continue;
    if (await pb.assetReferenced(job.id)) continue;
    let deleted = true;
    for (const k of [String(job.inputKey || ""), String(job.outputKey || "")]) {
      if (!k) continue;
      try {
        await transport.del(k);
      } catch (err) {
        deleted = false;
        log({ ev: "sweep-del-fail", key: k, err: String(err).slice(0, 200) });
      }
    }
    if (!deleted) continue;
    await pb.markStage(job.id, "swept");
    swept++;
  }
  if (swept) log({ ev: "sweep", swept, cutoff: cutoff.slice(0, 10) });
  return swept;
}

/** 存量分件数回填（2026-11-16 改件 PC 展示批）：本批之前 succeeded 的任务 pieces=0。
 *  idle 时每轮最多补 1 件（取字节解析有内存账，串行+限 1 与加工主责同纪律）。
 *  只写 upload_jobs.pieces（worker 教义不变），钩子职责六再复制到 mod_parts.pieceCount。
 *  补过 pieces>0 即不再被选中，天然幂等；失败只记日志不中断主责。
 *  ⚠ R-16 跟进：生产父进程默认不再提前 makeIO（保持瘦身给子进程留内存），
 *  回填所需 io 由 mainLoop 的 makeIo 工厂**首次回填时**惰性创建；回填本身仍同进程执行，
 *  属于已知剩余风险（独立于单件加工主链路，未纳入子进程 SLO）。 */
export async function backfillPieces({ pb, transport, io, limit = 1 }) {
  const jobs = await pb.listSucceededNoPieces(limit);
  let n = 0;
  for (const job of jobs) {
    const key = String(job.outputKey || "");
    if (!key) continue;
    try {
      const bytes = await transport.get(key);
      const pieces = await countPieces(io, bytes);
      await pb.setPieces(job.id, pieces);
      n++;
      log({ ev: "backfill-pieces", job: job.id, pieces });
    } catch (err) {
      log({ ev: "backfill-fail", job: job.id, err: String(err).slice(0, 200) });
    }
  }
  return n;
}

/**
 * @param {{ pb: any, transport: any, io?: any, makeIo?: (() => Promise<any>) | null,
 *   idleMs?: number, maxJobs?: number, maxIdlePasses?: number,
 *   sweepEveryMs?: number, reclaimEveryMs?: number, orphansEveryMs?: number,
 *   backfill?: boolean, limits?: any, executor?: "child" | "in-process" | null,
 *   childPath?: string | null, onEvent?: ((event: Record<string, unknown>) => void) | null }} args
 */
export async function mainLoop(args) {
  const {
    pb, transport,
    io = null,
    makeIo = null,
    executor = null,
    childPath = null,
    onEvent = null,
    idleMs = IDLE_MS,
    maxJobs = Infinity,
    maxIdlePasses = Infinity,
    sweepEveryMs = SWEEP_EVERY_MS,
    reclaimEveryMs = RECLAIM_EVERY_MS,
    orphansEveryMs = ORPHANS_EVERY_MS,
    backfill = false,
    limits = null,
  } = args;
  /* 上限配置在循环外解析一次：环境变量写错 → 启动即失败（fail closed），
     不会带着一半默认值跑生产；也不会在循环里每件重复解析。 */
  const cfg = limits || resolveWorkerLimits();
  /* R-16④：启动回收不能裸调用。进程刚崩溃重启时 PB 可能瞬时不可用（容器网络/迁移中），
     裸 await 会把 worker 直接带退出——过期租约没人回收，整个队列停摆。
     失败只记日志，并把 lastReclaim 置 0，让循环内第一次调度立刻重试。 */
  let reclaimed = { reclaimed: 0, failed: 0 };
  let startReclaimFailed = false;
  try {
    reclaimed = await pb.reclaimStale();
  } catch (err) {
    startReclaimFailed = true;
    log({ ev: "reclaim-start-fail", err: String(err).slice(0, 300), hint: "循环内会立即重试；租约任务不会丢" });
  }
  if (reclaimed.reclaimed || reclaimed.failed) log({ ev: "reclaim", ...reclaimed });
  if (startReclaimFailed) log({ ev: "reclaim", reclaimed: 0, failed: 0, degraded: true });
  log({
    ev: "start",
    transport: transport.name,
    pipeline: PIPELINE_VERSION,
    idleMs,
    worker: pb.workerId,
    leaseMs: pb.leaseMs,
    executor: executor || (io ? "in-process" : "child"),
    taskTimeoutMs: cfg.taskTimeoutMs,
    maxGlbBytes: cfg.maxGlbBytes,
    maxTriangles: cfg.maxTriangles,
    maxMeshes: cfg.maxMeshes,
    maxVertices: cfg.maxVertices,
    maxPrimitives: cfg.maxPrimitives,
    maxNodes: cfg.maxNodes,
    maxAccessorElements: cfg.maxAccessorElements,
    maxTextureBytes: cfg.maxTextureBytes,
    maxTextureSide: cfg.maxTextureSide,
    maxStlTriangles: cfg.maxStlTriangles,
  });
  let done = 0;
  let idle = 0;
  let lastSweep = 0; // 0 = 启动即扫一次（清扫幂等，重启重扫无副作用）
  let lastReclaim = startReclaimFailed ? 0 : Date.now(); // 启动失败 = 立刻补一次（见上）
  let lastOrphans = 0; // 0 = 启动先跑一次（dry-run 默认，安全）
  /* 回填用 io 惰性创建（生产父进程保持瘦身）；测试/本地自检直接注入 io 则直接用 */
  let backfillIo = io;
  while (done < maxJobs && idle < maxIdlePasses) {
    if (Date.now() - lastReclaim > reclaimEveryMs) {
      lastReclaim = Date.now();
      try {
        const again = await pb.reclaimStale();
        if (again.reclaimed || again.failed) log({ ev: "reclaim", ...again, periodic: true });
      } catch (err) {
        log({ ev: "reclaim-fail", err: String(err).slice(0, 300) });
      }
    }
    if (Date.now() - lastSweep > sweepEveryMs) {
      lastSweep = Date.now();
      try {
        await sweepOnce({ pb, transport });
        for (const reservation of await pb.expiredReservations()) {
          const { id, ownerId, ext } = reservation;
          if (!/^[a-zA-Z0-9]+$/.test(id) || !/^[a-zA-Z0-9]+$/.test(ownerId) ||
              !["glb", "stl"].includes(ext)) continue;
          await transport.del(`mod-parts/${ownerId}/ticket-${id}.${ext}`);
          await pb.releaseReservation(id);
        }
      } catch (err) {
        log({ ev: "sweep-fail", err: String(err).slice(0, 300) }); // 清扫失败不中断加工主责
      }
    }
    if (Date.now() - lastOrphans >= orphansEveryMs) {
      lastOrphans = Date.now();
      try {
        await sweepOrphansOnce({ pb, transport, log });
      } catch (err) {
        log({ ev: "sweep-orphans-fail", err: String(err).slice(0, 200) });
      }
    }
    /* R-16③ 失败隔离：runOnce 内部已兜住单件异常，这里再兜一层"连 runOnce 都 reject"
       的意外（领取/配置/未知分支）。一个坏任务/一次瞬时故障只能记日志，不能带走整批；
       本轮按空轮计，睡 idleMs 后继续重试。 */
    let r = null;
    try {
      r = await runOnce({ pb, transport, io, limits: cfg, executor, childPath, onEvent });
    } catch (err) {
      log({ ev: "job-isolate", err: String(err).slice(0, 300), worker: pb.workerId });
    }
    if (r) {
      done++;
      idle = 0; // 干成一件就把"连续空轮"计数清零：否则有界自检（maxIdlePasses=N）
      //          会在"跑了 N 件、其间累计空轮 N 次"时提前退出，把正常路径测成失败
      continue;
    }
    idle++;
    if (idle >= maxIdlePasses) break;
    /* 存量分件数回填只在守护进程开（backfill=true）；自检 mainLoop 默认关，
       测试桩 pb 无需补回填方法。每 idle 轮限 1 件，内存账与加工主责同纪律。 */
    if (backfill) {
      try {
        if (!backfillIo && typeof makeIo === "function") backfillIo = await makeIo();
        if (backfillIo) await backfillPieces({ pb, transport, io: backfillIo });
        else log({ ev: "backfill-skip", reason: "no-io" });
      } catch (err) {
        log({ ev: "backfill-pass-fail", err: String(err).slice(0, 300) });
      }
    }
    await new Promise((res) => setTimeout(res, idleMs));
  }
  return done;
}

/** 常驻周期（默认每天一次）：孤儿产物**只读巡检**（本阶段不提供任何删除入口） */
export const ORPHANS_EVERY_MS = 24 * 3600 * 1000;

export async function sweepOrphansOnce({ pb, transport, log, retentionDays = ORPHAN_RETENTION_DAYS, prefix = "mod-parts/" }) {
  /* 只读巡检：没有删除分支（本阶段明确不交付生产删除）。
     OSS transport 不支持列举 → 跳过并提示走人工 rclone 巡检脚本。 */
  if (typeof transport.list !== "function") {
    log({ ev: "sweep-orphans-skip", reason: "transport-no-list", hint: "用 npm run ops:orphans-patrol（rclone 清单）" });
    return { scanned: 0, plan: null, dryRun: true, skipped: "transport-no-list" };
  }
  const references = await pb.orphanSnapshot();
  const objects = await transport.list(prefix);
  const entries = (objects || []).map((o) => ({
    key: String(o.key || o.Key || ""),
    lastModified: o.lastModified || o.LastModified || o.mtime,
  }));
  const plan = planOrphanSweep({ entries, references, retentionMs: retentionDays * 86400000 });
  log({
    ev: "sweep-orphans-plan",
    scanned: plan.scanned,
    deletable: plan.deletable.length,
    kept: summarizeKept(plan.kept),
    snapshot: { jobs: references.totalItems.jobs, parts: references.totalItems.parts },
  });
  return { scanned: plan.scanned, plan, dryRun: true };
}

export function envConfig() {
  return {
    pb: {
      baseUrl: (process.env.LEMO_PB_SERVER_URL || "http://pocketbase:8090").replace(/\/+$/, ""),
      identity: "processor@lemo.local",
      password: process.env.WORKER_PASSWORD_FILE ? readFileSync(process.env.WORKER_PASSWORD_FILE, "utf8").trim() : "",
      /* 租约归属：多实例时每个进程必须有唯一 id（默认 主机名-pid） */
      workerId: process.env.LEMO_WORKER_ID || `${hostname()}-${process.pid}`,
      leaseMs: Number(process.env.LEMO_WORKER_LEASE_MS || "") || undefined,
      maxAttempts: Number(process.env.LEMO_WORKER_MAX_ATTEMPTS || "") || undefined,
    },
    oss: {
      ak: process.env.OSS_MODS_AK || "",
      sk: process.env.OSS_MODS_SK || "",
      bucket: process.env.OSS_MODS_BUCKET || "",
      // 内网优先（VPS 内免流量），缺则回落公网
      endpoint: process.env.OSS_MODS_INTERNAL_ENDPOINT || process.env.OSS_MODS_ENDPOINT || "",
    },
  };
}

async function boot() {
  const cfg = envConfig();
  if (!cfg.pb.identity || !cfg.pb.password) {
    console.error("[worker] 缺少加工身份凭据，无法领取任务");
    process.exit(1);
  }
  const pb = new Pb(cfg.pb);
  const transport = makeModelTransport(cfg.oss, process.env);
  /* R-16 跟进：**父进程不再提前 makeIO()**。加工在子进程里（task-child.mjs）自己做 IO，
     父进程保持瘦身（省下的 wasm 常驻内存留给子进程工作集）；回填用 io 由 makeIo 工厂惰性创建。 */
  await mainLoop({ pb, transport, executor: "child", makeIo: makeIO, backfill: true });
}

export function startWorker() {
  return boot().catch((e) => {
    console.error("[worker] 启动失败:", e?.message || e);
    process.exit(1);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startWorker();
