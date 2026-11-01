/**
 * 全路由基线截图工具（重构前后 UI 对照，B6 CSS 域拆分的强验证辅助）。
 *
 * 用法：node scripts/shot-routes.mjs [输出目录]
 *   默认输出：%TEMP%\lemo-refactor-backup\ui-baseline\
 * 前置：dev:3000 就绪 + Edge CDP 9222（启动参数见 README）。
 *
 * 协议（保证前后两轮截图可比）：
 *  1. 截图前先跑 clear-verify-storage.mjs（清拼装存档，否则首页"继续拼装"条不稳定）；
 *  2. 路由表中 /build/lm01 排最后（Workbench 挂载会写档，不污染其余页面）；
 *  3. 两轮截图之间不得改动 profile（同一 --user-data-dir）。
 *
 * 输出命名：{路由slug}-{宽度}.png，13 路由 × 4 宽度（390/768/1200/1600）= 52 张。
 */
const BASE = "http://127.0.0.1:9222";
const OUT = process.argv[2] ?? `${process.env.TEMP ?? "C:\\Users\\a5588\\AppData\\Local\\Temp"}\\lemo-refactor-backup\\ui-baseline`;
const WIDTHS = [390, 768, 1200, 1600];
const HEIGHT = 900;
/** 15 条路由（动态段取 mock 真实实例；lm01 写档特性固定排尾；M0-b 加改件索引两页） */
const ROUTES = [
  "/", "/build", "/cabinet", "/me", "/me/likes", "/me/favorites",
  "/notifications", "/posts/p1", "/publish", "/u/suzaku",
  "/u/suzaku/collections/set1", "/official/xinghe-heavy",
  "/mod-parts", "/mod-parts/mp1", "/build/lm01",
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (r) => (r === "/" ? "home" : r.slice(1).replaceAll("/", "-"));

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

/* 等 dev 就绪（首轮编译可能较慢） */
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch("http://localhost:3000/", { signal: AbortSignal.timeout(15000) });
    if (r.status === 200) { console.log(`dev 就绪（第 ${i + 1} 次探测）`); break; }
    if (i === 39) { console.error("dev 始终未返回 200，退出"); process.exit(1); }
  } catch { /* 编译中 */ }
  await sleep(3000);
}

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.find((t) => t.type === "page");
if (!page) { console.error("CDP 9222 无可用 page target，退出"); process.exit(1); }
const { send } = await connect(page.webSocketDebuggerUrl);
await send("Page.enable");

const fs = await import("node:fs");
fs.mkdirSync(OUT, { recursive: true });

let count = 0;
for (const route of ROUTES) {
  await send("Page.navigate", { url: `http://localhost:3000${route}` });
  // 3D 工作台软渲染初始化慢，多等；其余页面 6s 足够（含 dev 按需编译首访）
  await sleep(route === "/build/lm01" ? 14000 : 6000);
  for (const w of WIDTHS) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: HEIGHT, deviceScaleFactor: 1, mobile: w === 390 });
    await sleep(900); // 等响应式重排稳定
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const name = `${slug(route)}-${w}.png`;
    fs.writeFileSync(`${OUT}\\${name}`, Buffer.from(shot.data, "base64"));
    count++;
    console.log(`  [${count}/52] ${name}`);
  }
}
console.log(`\n完成：${count} 张截图 → ${OUT}`);
process.exit(0);
