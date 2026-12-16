// 独立只读探测进程。固定内网地址，无业务凭据，不转发响应正文。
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

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const probes = [
    ["web", "http://web:3000/api/ready", "ready", true],
    ["pocketbase", "http://pocketbase:8090/api/health", "code", 200],
  ];
  const states = new Map();
  const reported = new Set();
  while (true) {
    await Promise.all(probes.map(async ([service, url, field, expected]) => {
      const result = await check(url, field, expected);
      const state = transition(states.get(service) ?? { failures: 0, successes: 0, down: false }, result.ok);
      states.set(service, state);
      const at = new Date().toISOString();
      console.log(JSON.stringify({ at, service, ...result, ...state }));
      if (reported.has(service) === state.down) return;
      const event = { service, at, status: state.down ? "down" : "recovered" };
      if (await notify(process.env.LEMO_OPS_WEBHOOK, event)) {
        if (state.down) reported.add(service);
        else reported.delete(service);
        console.log(JSON.stringify(event));
      } else console.error(JSON.stringify({ service, at, error: "告警未送达，将重试" }));
    }));
    await sleep(30000);
  }
}
