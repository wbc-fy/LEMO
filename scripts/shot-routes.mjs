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
/** 被测站点基址：默认本地栈；SHOT_BASE=https://lemo67.com 打生产（CORS/发版复核用） */
const SITE = process.env.SHOT_BASE ?? "http://localhost:3000";
const OUT = process.argv[2] ?? `${process.env.TEMP ?? "C:\\Users\\a5588\\AppData\\Local\\Temp"}\\lemo-refactor-backup\\ui-baseline`;
const WIDTHS = [390, 768, 1200, 1600];
const HEIGHT = 900;
/** 14 条路由（动态段取 mock 真实实例；lm01 写档特性固定排尾；M0-c 改件并入预拼装，
 *  列表路由退役只剩条目页，/build 即含改件混排） */
const ROUTES = [
  "/", "/build", "/cabinet", "/me", "/me/likes", "/me/favorites",
  "/notifications", "/posts/p1", "/publish", "/u/suzaku",
  "/u/suzaku/collections/set1", "/official/xinghe-heavy",
  "/mod-parts/mp1", "/build/lm01", "/publish/mod-part", "/me/parts",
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

/* 等站点就绪（首轮编译可能较慢）。⚠ 连接被拒也要计入失败并在最后硬退出——
   旧版只在"返回了非 200"时退出，连接拒绝被 catch 吞掉后照常跑完，
   产出整批错误页截图当结果（2026-11-02 实证，一批 60 张全是拒绝页） */
let ready = false;
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`${SITE}/`, { signal: AbortSignal.timeout(15000) });
    if (r.status === 200) { console.log(`站点就绪（第 ${i + 1} 次探测）`); ready = true; break; }
  } catch { /* 编译中/拒绝连接 */ }
  await sleep(3000);
}
if (!ready) { console.error(`✗ ${SITE} 始终未返回 200，退出（不出垃圾图）`); process.exit(1); }

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.find((t) => t.type === "page");
if (!page) { console.error("CDP 9222 无可用 page target，退出"); process.exit(1); }
const { send } = await connect(page.webSocketDebuggerUrl);
await send("Page.enable");

const fs = await import("node:fs");
fs.mkdirSync(OUT, { recursive: true });

let count = 0;
for (const route of ROUTES) {
  await send("Page.navigate", { url: `${SITE}${route}` });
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
