/**
 * ============================================================
 * 乐模 LEMO —— 单任务加工子进程入口（R-16 跟进，2026-12-07）
 * ============================================================
 * 为什么必须独立进程：`Promise.race` 的 timer 是宏任务，**纯同步死循环 / wasm 解码卡死期间
 * 事件循环不转**，父进程的 `withTimeout` 根本不会触发。把「下载后到产物字节」这段纯 CPU
 * 加工放进 fork 出来的子进程，父进程才能真正在到点时 `kill("SIGKILL")` 收场。
 *
 * 分工（父进程 worker/index.mjs 负责）：
 *   - PocketBase 登录/领取/心跳/结算、OSS head/get/put、租约判定；
 *   - 临时目录创建与删除（子进程被杀时父进程 finally 整目录删除，Windows 句柄随进程退出释放）。
 * 子进程只做（本文件）：
 *   - 读父进程写好的临时输入文件 → 复杂度闸门（父进程已闸一次，这里纵深再闸一次）
 *     → gltf-transform 五步加工 → 把产物字节写到临时输出文件 → 经 IPC 回报统计。
 *
 * 输入：env `LEMO_TASK_PAYLOAD` = JSON
 *   { jobId, inputPath, outputPath, limits: { maxGlbBytes, maxTriangles, ... } }
 *
 * 退出码约定：0 = 成功且已 IPC 回报；非 0 = 失败（父进程按「子进程崩溃」判该任务失败）。
 * 崩溃/被杀都不影响父进程队列：父进程只以 exit/close 事件为准，超时走 SIGKILL。
 */
import { readFileSync, writeFileSync } from "node:fs";

import { inspectGlb, assertWithinLimits } from "./limits.mjs";
import { makeIO, processGlb } from "./process.mjs";

const MAX_ERR = 500;

/** 回报给父进程：IPC 通道断开（父进程已退出）时直接结束，避免成孤儿进程 */
function send(message) {
  return new Promise((resolve) => {
    if (typeof process.send !== "function" || !process.connected) return resolve(false);
    try {
      process.send(message, () => resolve(true));
    } catch {
      resolve(false);
    }
  });
}

function parsePayload() {
  const raw = process.env.LEMO_TASK_PAYLOAD;
  if (!raw) throw new Error("子进程缺少 LEMO_TASK_PAYLOAD，无法确定要加工哪件");
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    throw new Error(`子进程 LEMO_TASK_PAYLOAD 不是合法 JSON（${String(err).slice(0, 120)}）`);
  }
  if (!payload || typeof payload !== "object") throw new Error("子进程 payload 不是对象");
  const { jobId, inputPath, outputPath } = payload;
  if (typeof inputPath !== "string" || !inputPath) throw new Error("子进程 payload 缺 inputPath");
  if (typeof outputPath !== "string" || !outputPath) throw new Error("子进程 payload 缺 outputPath");
  const limits = payload.limits && typeof payload.limits === "object" ? payload.limits : {};
  return { jobId: String(jobId || ""), inputPath, outputPath, limits };
}

async function run() {
  const t0 = Date.now();
  const { jobId, inputPath, outputPath, limits } = parsePayload();

  // 父进程把输入字节写成临时文件；这里只读一次，BIN 解码全部发生在子进程
  const bytes = new Uint8Array(readFileSync(inputPath));
  // 纵深防御：父进程已按同一份 limits 闸过一次，但子进程不信任任何外部输入
  if (Number.isSafeInteger(limits.maxGlbBytes) && bytes.byteLength > limits.maxGlbBytes) {
    throw new Error(`输入 ${bytes.byteLength} 字节超上限 ${limits.maxGlbBytes}（子进程二次闸门）`);
  }
  const complexity = assertWithinLimits(inspectGlb(bytes), limits);

  const io = await makeIO();
  const res = await processGlb(io, bytes);
  if (!res.bytes || res.bytes.length === 0) throw new Error("加工产物为空（子进程）");
  writeFileSync(outputPath, res.bytes);

  await send({
    ok: true,
    jobId,
    stats: res.stats,
    complexity,
    stages: res.stages,
    ms: Date.now() - t0,
    rssMB: Math.round(process.memoryUsage().rss / 1048576),
  });
  return 0;
}

run()
  .then((code) => process.exit(code))
  .catch(async (err) => {
    const message = String(err && err.message ? err.message : err).slice(0, MAX_ERR);
    process.stderr.write(`[task-child] ${message}\n`);
    await send({ ok: false, jobId: String(process.env.LEMO_TASK_JOB_ID || ""), error: message });
    process.exit(1);
  });

/* 父进程退出（容器重启/被杀）后 IPC 会断开：本进程不应继续空转占 CPU。
   注意：纯同步死循环期间收不到该事件，但那种情况父进程会用 SIGKILL 收场。 */
process.on("disconnect", () => process.exit(1));
