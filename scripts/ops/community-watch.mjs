// 独立只读探测进程。固定内网地址，无业务凭据，不转发响应正文。
import { lstat, statfs } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

export function transition(state, ok) {
  const failures = ok ? 0 : state.failures + 1;
  const successes = ok ? state.successes + 1 : 0;
  const down = state.down ? successes < 2 : failures >= 3;
  return { failures, successes, down };
}

export async function check(url, field, expected) {
  const started = Date.now();
  let ok = false;
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
    ok = response.ok && (await response.json())[field] === expected;
  } catch { /* 网络错误按不可用处理 */ }
  return { ok, ms: Date.now() - started };
}

export async function notify(hook, event) {
  if (!hook) return true;
  try {
    if (new URL(hook).protocol !== "https:") return false;
    const response = await fetch(hook, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
      headers: { "content-type": "application/json" }, body: JSON.stringify(event),
    });
    await response.body?.cancel();
    return response.ok;
  } catch { return false; }
}

// 与 Caddy 同样按非特权用户可用块计算，保留块不能算入可用空间。
const GiB = 1024 ** 3;
export function capacity({ blocks, bfree, bavail, bsize, files, ffree }) {
  if (![blocks, bfree, bavail, bsize, files, ffree].every(Number.isSafeInteger) ||
      blocks <= 0 || bsize <= 0 || bfree < 0 || bfree > blocks ||
      bavail > bfree || files < 0 || ffree < 0) {
    throw new Error("invalid filesystem statistics");
  }
  const available = Math.max(0, bavail);
  const used = blocks - bfree;
  const usedPercent = Math.ceil(100 * used / (used + available || 1));
  const freeBytes = available * bsize;
  // Docker Desktop 共享盘可能返回合成 inode 数（ffree > files），不能丢弃有效的字节统计。
  const inodeKnown = files > 0 && ffree <= files;
  const lowInodes = inodeKnown && ffree / files <= 0.05;
  const ok = usedPercent < 85 && freeBytes >= 2 * GiB && !lowInodes;
  return { ok, usedPercent, freeMiB: Math.floor(freeBytes / 1024 ** 2), inodeKnown, lowInodes };
}

export async function checkDisk(marker) {
  try {
    const st = await lstat(marker);
    if (!st.isFile() || st.size !== 0) return { ok: false, error: "invalid-marker" };
    return capacity(await statfs(marker));
  } catch {
    return { ok: false, error: "disk-unavailable" };
  }
}

// 只把状态变化交给 HTTPS 通道。统计数字和故障细节仅供本机巡检。
export function reporter(send, log = console.log, warn = console.error) {
  const states = new Map();
  const reported = new Set();
  return async (service, result) => {
    const state = transition(states.get(service) ?? { failures: 0, successes: 0, down: false }, result.ok);
    states.set(service, state);
    const at = new Date().toISOString();
    log(JSON.stringify({ at, service, ...result, ...state }));
    if (reported.has(service) === state.down) return;
    const event = { service, at, status: state.down ? "down" : "recovered" };
    if (await send(event)) {
      if (state.down) reported.add(service);
      else reported.delete(service);
      log(JSON.stringify(event));
    } else warn(JSON.stringify({ service, at, error: "告警未送达，将重试" }));
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const diskOnly = process.argv.includes("--disk-only");
  const probes = diskOnly ? [
    ["disk-pb", () => checkDisk("/capacity/pb")],
    ["disk-caddy", () => checkDisk("/capacity/caddy")],
  ] : [
    ["web", () => check("http://web:3000/api/ready", "ready", true)],
    ["pocketbase", () => check("http://pocketbase:8090/api/health", "code", 200)],
  ];
  const report = reporter(event => notify(process.env.LEMO_OPS_WEBHOOK, event));
  while (true) {
    await Promise.all(probes.map(async ([service, probe]) => report(service, await probe())));
    await sleep(30000);
  }
}
