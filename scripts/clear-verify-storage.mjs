/**
 * 验证环境准备工具：清除验证 profile 的 localStorage 预拼装存档（lemo.build.*）。
 *
 * 为什么需要：Workbench 挂载即断点恢复 + 自动写档。若 profile 残留进度存档，
 * verify-3d 的 [B] 断言会因"下一步"按钮 disabled 而误报失败（满档时推进 0 步）；
 * 基线截图的首页"继续拼装"条也会因存档出现/消失导致前后不一致。
 *
 * 做法：导航到同 origin 的轻量页 /me（不挂载 Workbench，避免读档/回写），清键后退出。
 * 前置：dev:3000 就绪 + Edge CDP 9222 已按 README 参数启动。
 * 用法：node scripts/clear-verify-storage.mjs
 */
const BASE = "http://127.0.0.1:9222";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map(); let id = 0; const listeners = [];
    ws.onopen = () => resolve({ send, on: (fn) => listeners.push(fn) });
    ws.onerror = () => reject(new Error("ws error"));
    function send(method, params = {}) {
      return new Promise((res, rej) => { const mid = ++id; pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params })); });
    }
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
      else listeners.forEach((fn) => fn(m));
    };
  });
}

/* 等 CDP 就绪（Edge 启动可能慢） */
let list = null;
for (let i = 0; i < 20; i++) {
  try {
    list = await (await fetch(`${BASE}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
    if (list.some((t) => t.type === "page")) break;
  } catch { /* 未就绪 */ }
  await sleep(1500);
}
if (!list?.some((t) => t.type === "page")) { console.error("CDP 9222 未就绪，退出"); process.exit(1); }

const page = list.find((t) => t.type === "page");
const { send } = await connect(page.webSocketDebuggerUrl);
await send("Page.enable");
await send("Page.navigate", { url: "http://localhost:3000/me" });
await sleep(6000); // 等页面加载（/me 是静态页，通常很快）

const r = await send("Runtime.evaluate", {
  expression: `(() => {
    const removed = Object.keys(localStorage).filter(k => k.startsWith("lemo.build."));
    removed.forEach(k => localStorage.removeItem(k));
    return { removed, rest: Object.keys(localStorage) };
  })()`,
  returnByValue: true,
});
console.log("已清除存档键:", JSON.stringify(r.result.value));
process.exit(0);
