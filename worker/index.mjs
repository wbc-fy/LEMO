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
 */
import { pathToFileURL } from "node:url";

import { Pb } from "./pb.mjs";
import { makeIO, processGlb, PIPELINE_VERSION } from "./process.mjs";
import { makeOssTransport } from "./transport-oss.mjs";

const IDLE_MS = 30_000;
/** 与 src/lib/config.ts 的 modGlbConfig.maxBytes 同值（两处同步；签发先拦，这里是兜底） */
const MAX_INPUT_BYTES = 32 * 1024 * 1024;

const log = (obj) => console.log(JSON.stringify({ at: new Date().toISOString(), ...obj }));

/** 跑一件；没有可领的就返回 null */
export async function runOnce({ pb, transport, io }) {
  const job = await pb.claimNext();
  if (!job) return null;
  const t0 = Date.now();
  log({ ev: "claim", job: job.id, part: job.partId, transport: transport.name });
  try {
    await pb.setStage(job.id, "download");
    const bytes = await transport.get(job.inputKey);
    // 兜底闸门：任务行可由超管直造，签发侧的上限管不到它
    if (bytes.length > MAX_INPUT_BYTES) {
      throw new Error(`输入 ${Math.round(bytes.length / 1024 / 1024)}MB 超上限 ${MAX_INPUT_BYTES / 1024 / 1024}MB`);
    }
    await pb.setStage(job.id, "optimize");
    const res = await processGlb(io, bytes);
    if (!res.bytes || res.bytes.length === 0) throw new Error("加工产物为空");

    // 版本进键名而不是加字段：将来换参数重跑时新旧产物天然并存
    const outKey = `${job.inputKey.replace(/\.glb$/i, "")}.processed.${PIPELINE_VERSION}.glb`;
    await pb.setStage(job.id, "upload");
    await transport.put(outKey, res.bytes);

    await pb.succeed(job.id, {
      outputKey: outKey,
      originalBytes: res.stats.inBytes,
      optimizedBytes: res.stats.outBytes,
    });
    log({
      ev: "done",
      job: job.id,
      ms: Date.now() - t0,
      inMB: +(res.stats.inBytes / 1048576).toFixed(2),
      outMB: +(res.stats.outBytes / 1048576).toFixed(2),
      pct: +((100 * res.stats.outBytes) / res.stats.inBytes).toFixed(1),
      meshes: res.stats.meshes,
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
    });
    return { id: job.id, ok: true, stats: res.stats };
  } catch (e) {
    const msg = e?.message || String(e);
    await pb.fail(job.id, msg);
    log({ ev: "fail", job: job.id, ms: Date.now() - t0, err: msg.slice(0, 300) });
    return { id: job.id, ok: false, error: msg };
  }
}

/**
 * 常驻循环。两个上界是给自检留的接缝，不是业务开关：
 *   maxJobs      —— 跑够几件就停（守护进程 = Infinity）
 *   maxIdlePasses —— 连续几轮"没活干"就停（守护进程 = Infinity，即永远轮询）
 * 没有 maxIdlePasses 时，"无任务"这条路径在测试里根本退不出来。
 */
export async function mainLoop({ pb, transport, io, idleMs = IDLE_MS, maxJobs = Infinity, maxIdlePasses = Infinity }) {
  const reclaimed = await pb.reclaimStale();
  if (reclaimed) log({ ev: "reclaim", count: reclaimed });
  log({ ev: "start", transport: transport.name, pipeline: PIPELINE_VERSION, idleMs });
  let done = 0;
  let idle = 0;
  while (done < maxJobs && idle < maxIdlePasses) {
    const r = await runOnce({ pb, transport, io });
    if (r) {
      done++;
      continue;
    }
    idle++;
    if (idle >= maxIdlePasses) break;
    await new Promise((res) => setTimeout(res, idleMs));
  }
  return done;
}

export function envConfig() {
  return {
    pb: {
      baseUrl: (process.env.LEMO_PB_SERVER_URL || "http://pocketbase:8090").replace(/\/+$/, ""),
      identity: process.env.SUPERUSER_EMAIL || "",
      password: process.env.SUPERUSER_PASSWORD || "",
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
    console.error("[worker] 缺 SUPERUSER_EMAIL/SUPERUSER_PASSWORD，无法领取任务");
    process.exit(1);
  }
  const pb = new Pb(cfg.pb);
  const transport = makeOssTransport(cfg.oss);
  const io = await makeIO();
  await mainLoop({ pb, transport, io });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  boot().catch((e) => {
    console.error("[worker] 启动失败:", e?.message || e);
    process.exit(1);
  });
}
