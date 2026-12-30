/**
 * ============================================================
 * 乐模 LEMO —— 单任务加工子进程调度器（R-16 跟进，2026-12-07）
 * ============================================================
 * 这个模块只干一件事：把「单件加工」放到独立的 fork 子进程里跑，并保证**有界**。
 *
 * 为什么不用 `Promise.race`：它的 timer 是宏任务，纯同步死循环期间事件循环不转，
 * 定时器根本不会触发（上一轮 task-hardening 已把这条如实记为剩余风险）。本模块的做法：
 *   1. 父进程把输入字节写到临时目录（子进程只读文件，避免大 Buffer 走 IPC）；
 *   2. `fork(worker/task-child.mjs)`，payload 走 env（路径 + 上限数字，体积很小）；
 *   3. 父进程 `setTimeout` 到点 → `child.kill("SIGKILL")`（Windows 上等价 TerminateProcess）；
 *   4. **只在收到 `exit`/`close` 事件（子进程确认退出）之后才 settle**——
 *      runOnce 因此不可能在子进程还活着时去领取下一个任务；
 *   5. 临时目录在 finally 里整目录删除（超时被杀同样删，Windows 句柄随进程退出释放）。
 *
 * 子进程崩溃/非零退出码 = 该任务失败（由 runOnce 走既有 pb.fail），不影响后续任务。
 *
 * 事件（onEvent 回调，测试用它断言「exit 之后才 claim」的顺序）：
 *   task-child-start / task-child-timeout / task-child-kill / task-child-kill-escalate /
 *   task-child-exit / task-child-cleanup-fail
 *
 * ⚠ 剩余风险（诚实登记）：父进程若被 SIGKILL，子进程可能短暂存活到自身结束；
 *   Docker 容器重启会连带杀掉整个 pid 命名空间，故生产可接受。子进程内
 *   `process.on("disconnect")` 也会在 IPC 断开时自行退出（同步死循环期间除外）。
 */
import { fork } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { TaskTimeoutError } from "./limits.mjs";

/** 生产子进程入口；测试通过 childPath 注入替身脚本 */
export const DEFAULT_TASK_CHILD = fileURLToPath(new URL("../../worker/task-child.mjs", import.meta.url));

/** 超时 SIGKILL 后等退出确认的宽限；真到这一步说明 kill 没生效，再补一刀并继续等。 */
const KILL_ESCALATE_MS = 5000;
/** 收到 exit 后等 close（stdio 收尾）的兜底时长；正常 <50ms，兜底只为不吃掉结果消息。 */
const CLOSE_FALLBACK_MS = 2000;
/** stdout/stderr 只保留尾部，防止子进程刷日志把父进程内存打满 */
const OUTPUT_TAIL = 8000;

function tail(text) {
  return text.length > OUTPUT_TAIL ? text.slice(-OUTPUT_TAIL) : text;
}

/**
 * 在独立子进程里跑一件加工。
 *
 * @param {{
 *   jobId: string,
 *   inputBytes: Uint8Array,
 *   limits: Record<string, number>,
 *   timeoutMs: number,
 *   childPath?: string,
 *   onEvent?: (event: Record<string, unknown>) => void,
 * }} args
 * @returns {Promise<{ ok: true, bytes: Uint8Array, stats: any, complexity: any, stages: any, ms: number }>}
 */
export function runTaskInChild({
  jobId,
  inputBytes,
  limits = {},
  timeoutMs,
  childPath = DEFAULT_TASK_CHILD,
  onEvent = null,
}) {
  const budget = Number(timeoutMs);
  if (!Number.isFinite(budget) || budget <= 0) {
    return Promise.reject(new Error(`子进程硬超时配置非法（${timeoutMs}），拒绝执行：无法保证单任务有界`));
  }
  if (!(inputBytes instanceof Uint8Array) || inputBytes.byteLength === 0) {
    return Promise.reject(new Error("子进程加工缺少输入字节"));
  }

  const startedAt = Date.now();
  const emit = (event) => {
    const payload = { at: Date.now(), jobId, ...event };
    try {
      if (typeof onEvent === "function") onEvent(payload);
    } catch {
      /* 观测回调不能影响加工 */
    }
  };

  let dir = null;
  let inputPath = "";
  let outputPath = "";
  try {
    dir = mkdtempSync(join(tmpdir(), "lemo-task-"));
    inputPath = join(dir, "input.glb");
    outputPath = join(dir, "output.glb");
    writeFileSync(inputPath, inputBytes);
  } catch (err) {
    // 连临时文件都写不了：直接判该任务失败，不 fork
    if (dir) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch {
        /* 清理失败只影响磁盘，不影响本次判定 */
      }
    }
    return Promise.reject(new Error(`子进程加工准备失败（临时文件）：${String(err?.message || err).slice(0, 300)}`));
  }

  return new Promise((resolve, reject) => {
    let child = null;
    let settled = false;
    let exitSeen = false;
    let timedOut = false;
    let spawnError = null;
    let result = null;
    let stdoutTail = "";
    let stderrTail = "";
    let killTimer = null;
    let escalateTimer = null;
    let closeFallbackTimer = null;

    const clearTimers = () => {
      for (const t of [killTimer, escalateTimer, closeFallbackTimer]) if (t) clearTimeout(t);
      killTimer = escalateTimer = closeFallbackTimer = null;
    };

    /** 临时目录清理：整目录删（输入/输出/父进程 sidecar 都在这）；失败只记事件不改变判定 */
    const cleanup = () => {
      if (!dir) return;
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch (err) {
        emit({ ev: "task-child-cleanup-fail", dir, err: String(err?.message || err).slice(0, 200) });
      }
    };

    /** 唯一的 settle 出口：清理临时目录后 resolve/reject */
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimers();
      cleanup();
      if (err) reject(err);
      else resolve(value);
    };

    const killChild = (reason) => {
      if (!child) return;
      // 已退出（exit 事件可能还没派发到本 tick）就没必要再 kill
      if (child.exitCode !== null || child.signalCode !== null) return;
      let killed = false;
      try {
        // Windows 上 Node 的 SIGKILL 等价 TerminateProcess；POSIX 下不可被捕获
        killed = child.kill("SIGKILL");
      } catch (err) {
        emit({ ev: "task-child-kill-fail", reason, err: String(err?.message || err).slice(0, 200) });
        return;
      }
      emit({ ev: "task-child-kill", reason, pid: child.pid, ok: killed });
    };

    /** 拿到 exit/close 后的统一判定：超时 > 崩溃 > 无结果 > 成功 */
    const finalizeAfterExit = (code, signal) => {
      const ms = Date.now() - startedAt;
      const exitInfo = { code, signal };
      if (timedOut) {
        // 关键顺序保证：这里已经收到 exit/close，子进程确认退出后才让 runOnce 失败、
        // 才可能进入下一次 claim；且错误类型是 TaskTimeoutError（runOnce 据此判超时）。
        finish(
          new TaskTimeoutError(
            `单任务 ${jobId} 加工子进程超时（${budget}ms），已 SIGKILL 且确认退出（code=${code}, signal=${signal}）`
          )
        );
        return;
      }
      if (spawnError && code === null && signal === null) {
        finish(new Error(`加工子进程启动失败：${String(spawnError?.message || spawnError).slice(0, 300)}`));
        return;
      }
      if (code !== 0) {
        const detail = stderrTail.trim() ? `；stderr: ${stderrTail.trim().slice(0, 400)}` : "";
        finish(new Error(`加工子进程异常退出（code=${code}, signal=${signal}）${detail}`));
        return;
      }
      if (!result || result.ok !== true) {
        const detail = stderrTail.trim() ? `；stderr: ${stderrTail.trim().slice(0, 400)}` : "";
        finish(new Error(`加工子进程未回报成功结果（重跑可恢复）${detail}`));
        return;
      }
      if (result.jobId && String(result.jobId) !== String(jobId)) {
        finish(new Error(`加工子进程回报的任务 ${result.jobId} 与当前任务 ${jobId} 不一致，拒绝采信`));
        return;
      }
      let bytes;
      try {
        bytes = new Uint8Array(readFileSync(outputPath));
      } catch (err) {
        finish(new Error(`读取加工子进程产物失败：${String(err?.message || err).slice(0, 300)}`));
        return;
      }
      if (bytes.byteLength === 0) {
        finish(new Error("加工子进程产物为空"));
        return;
      }
      const cap = Number.isSafeInteger(limits.maxGlbBytes)
        ? Math.max(limits.maxGlbBytes * 2, 8 * 1024 * 1024)
        : 128 * 1024 * 1024;
      if (bytes.byteLength > cap) {
        finish(new Error(`加工子进程产物异常大（${bytes.byteLength} 字节 > ${cap}），判该任务失败`));
        return;
      }
      emit({ ev: "task-child-done", ms, outBytes: bytes.byteLength, exit: exitInfo });
      finish(null, {
        ok: true,
        bytes,
        stats: result.stats,
        complexity: result.complexity,
        stages: result.stages,
        ms,
        exit: exitInfo,
      });
    };

    try {
      child = fork(childPath, [], {
        // payload 走 env：只有路径与数字，远小于参数上限；避免大 Buffer 过 IPC
        env: {
          // 解码进程只处理本地文件，不继承对象存储密钥和加工身份凭据路径。
          ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
            !/^(R2_|OSS_|WORKER_PASSWORD_FILE$)/i.test(key))),
          LEMO_TASK_PAYLOAD: JSON.stringify({ jobId, inputPath, outputPath, limits }),
          LEMO_TASK_JOB_ID: String(jobId),
          // 子进程自己也是 worker 逻辑：显式标记，排障时一眼能认出是 fork 出来的加工进程
          LEMO_TASK_CHILD_PROCESS: "1",
        },
        // 不继承 --inspect 等父进程调试参数（否则多任务并发会端口冲突）
        execArgv: [],
        // stdin 不要，stdout/stderr 收尾进日志，IPC 传结果
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        windowsHide: true,
      });
    } catch (err) {
      finish(new Error(`加工子进程 fork 失败：${String(err?.message || err).slice(0, 300)}`));
      return;
    }

    emit({ ev: "task-child-start", pid: child.pid, timeoutMs: budget, dir });

    child.on("message", (message) => {
      if (!message || typeof message !== "object") return;
      // 约定：唯一一条结果消息（不再有进度消息），收到即暂存，等 exit 后判定
      result = message;
    });
    child.stdout?.on("data", (chunk) => {
      stdoutTail = tail(stdoutTail + String(chunk));
    });
    child.stderr?.on("data", (chunk) => {
      stderrTail = tail(stderrTail + String(chunk));
    });
    child.on("error", (err) => {
      spawnError = err;
      // fork 的 spawn 失败（如入口不存在）时不会再有 exit 事件：直接判失败
      if (child.pid === undefined) {
        finish(new Error(`加工子进程启动失败：${String(err?.message || err).slice(0, 300)}`));
      } else {
        emit({ ev: "task-child-error", err: String(err?.message || err).slice(0, 200) });
      }
    });
    child.on("exit", (code, signal) => {
      exitSeen = true;
      emit({ ev: "task-child-exit", code, signal, timedOut, ms: Date.now() - startedAt });
      // 结果消息可能比 exit 稍晚到（IPC 正在排空）→ 等 close/兜底再判定
      closeFallbackTimer = setTimeout(() => finalizeAfterExit(code, signal), CLOSE_FALLBACK_MS);
      if (typeof closeFallbackTimer.unref === "function") closeFallbackTimer.unref();
    });
    child.on("close", (code, signal) => {
      if (!exitSeen) emit({ ev: "task-child-exit", code, signal, timedOut, ms: Date.now() - startedAt });
      finalizeAfterExit(code, signal);
    });

    killTimer = setTimeout(() => {
      timedOut = true;
      emit({ ev: "task-child-timeout", timeoutMs: budget, pid: child?.pid });
      killChild("timeout");
      // 理论上 SIGKILL 立即生效；万一没退，宽限后再补一刀，仍以 exit 为准
      escalateTimer = setTimeout(() => {
        emit({ ev: "task-child-kill-escalate", pid: child?.pid });
        killChild("timeout-escalate");
      }, KILL_ESCALATE_MS);
      if (typeof escalateTimer.unref === "function") escalateTimer.unref();
    }, budget);
    if (typeof killTimer.unref === "function") killTimer.unref();
  });
}
