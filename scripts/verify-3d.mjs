/**
 * 验证 Viewport3D 自研标注层（替代 drei Html）竞态修复：
 *  A. /build/lm01 工作台正常渲染（Canvas 存在、无 overlay 错误）
 *  B. 推进装配步骤（标注只对"可见"零件显示；步骤 1 时仅底座幽灵可见）
 *  C. 扫描点击可见零件 → 选中标注出现（partLabel3d visible）
 *  D. 再点同零件 → 取消选中（标注 hidden）
 *  E. 快速交替：零件点/空白点 ×6 → 无任何 "synchronously unmount" 竞态错误
 *  F. 水口开关，当前 lm01 资产无水口标注。
 *  G. 步骤推进与点选并发（installed 变化触发重渲染的最恶劣场景）
 *  H. 全程 console 清洁度
 * 注：three.js Raycaster 不检查 visible，扫描可能选中"不可见"零件（信息浮层出现
 *     但标注正确地保持隐藏）——这是既有行为，扫描以"标注可见"为命中判据。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.LEMO_VERIFY_CDP || "http://127.0.0.1:9222";
const SITE = process.env.LEMO_VERIFY_WEB || "http://localhost:3000";
const SHOTS = process.env.LEMO_VERIFY_SHOTS || ".shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`  ${ok ? "✅" : "❌"} ${name}${extra ? `（${extra}）` : ""}`); };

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

/* ---- 等 dev 编译就绪 ---- */
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(`${SITE}/build/lm01`, { signal: AbortSignal.timeout(15000) });
    if (r.status === 200) { console.log(`dev 就绪（第 ${i + 1} 次探测）`); break; }
    if (i === 39) { console.error("dev 始终未返回 200，退出"); process.exit(1); }
  } catch { /* 编译中 */ }
  await sleep(3000);
}

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.find((t) => t.type === "page");
const { send, on } = await connect(page.webSocketDebuggerUrl);
await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const badConsole = [];   // 竞态错误（本次修复目标）
const otherErrors = [];  // 其他任何 console 错误/异常（防改造引入新问题）
// THREE.Clock 弃用警告来自 R3F/drei 上游内部（three 0.18x），与本仓库代码无关（src 无 Clock 引用）
const IGNORE = /Failed to load resource|ERR_CONNECTION|8090|favicon|React DevTools|Download the React|hot-update|localStorage|THREE\.Clock/i;
on((m) => {
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
    const t = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    if (/synchronously unmount|race condition/i.test(t)) badConsole.push(t.slice(0, 200));
    else if (t.trim() && !IGNORE.test(t)) otherErrors.push(t.slice(0, 160));
  }
  if (m.method === "Runtime.exceptionThrown") {
    const t = JSON.stringify(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (/synchronously unmount/i.test(t)) badConsole.push(t.slice(0, 200));
    else if (!IGNORE.test(t)) otherErrors.push(t.slice(0, 160));
  }
});

async function evalJs(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true });
  return r.result.value;
}
async function mouseClick(x, y) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}
const visibleLabels = () => evalJs(`[...document.querySelectorAll('[class*="partLabel3d"]')].filter(s => getComputedStyle(s).visibility === 'visible').map(s => s.textContent)`);
const visibleBadges = () => evalJs(`[...document.querySelectorAll('[class*="gateDot3d"]')].filter(s => getComputedStyle(s).visibility === 'visible').length`);
const overlayError = () => evalJs(`(() => { const p = document.querySelector('nextjs-portal'); if (!p?.shadowRoot) return null; const d = p.shadowRoot.querySelector('[data-nextjs-dialog]'); return d ? d.textContent.slice(0, 300) : null; })()`);
const clickNext = () => evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === '下一步' && !x.disabled); if (!b) return false; b.click(); return true; })()`);
async function shot(name) {
  const r = await send("Page.captureScreenshot", { format: "png" });
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.data, "base64"));
  console.log(`  saved ${name}`);
}

console.log("\n[A] 工作台渲染");
await send("Page.navigate", { url: `${SITE}/build/lm01` });
await sleep(12000); // swiftshader 软渲染初始化较慢
check("Canvas 存在", await evalJs(`Boolean(document.querySelector('canvas'))`));
check("无加载错误", (await overlayError()) === null, (await overlayError()) ?? "");

const rect = await evalJs(`(() => { const c = document.querySelector('canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
if (!rect || !rect.w || !rect.h) {
  // 防御：Canvas 缺失/零尺寸时提前退出，避免后续 rect.x 抛 TypeError
  check("Canvas 具有有效尺寸", false, rect ? `尺寸 ${rect.w}x${rect.h}` : "Canvas 不存在");
  console.log(`\n结果：${pass} 通过 / ${fail} 失败（Canvas 未就绪，提前退出）`);
  process.exit(1);
}

console.log("\n[B] 推进装配步骤 5 次（让多数零件进入可见的实装态）");
let steps = 0;
for (let i = 0; i < 5; i++) {
  if (!(await clickNext())) break;
  steps++;
  await sleep(900);
}
await sleep(800);
check("步骤推进成功", steps >= 3, `推进 ${steps} 步`);

console.log("\n[C] 扫描点击可见零件");
let hit = null;
outer:
for (let fy = 0.28; fy <= 0.78; fy += 0.05) {
  for (let fx = 0.35; fx <= 0.65; fx += 0.05) {
    const x = Math.round(rect.x + rect.w * fx), y = Math.round(rect.y + rect.h * fy);
    await mouseClick(x, y);
    await sleep(240);
    const labels = await visibleLabels();
    if (labels.length > 0) { hit = { x, y, label: labels[0] }; break outer; }
  }
}
check("命中可见零件并出现选中标注", hit !== null, hit?.label ?? "扫描未命中可见零件");

if (hit) {
  await shot("3d-01-part-selected");

  console.log("\n[D] 再点同零件取消选中（toggleSelect）");
  await mouseClick(hit.x, hit.y);
  await sleep(500);
  check("标注已隐藏", (await visibleLabels()).length === 0);

  console.log("\n[E] 快速交替点击（零件/空白 ×6，触发原竞态场景）");
  const blankX = Math.round(rect.x + rect.w * 0.06), blankY = Math.round(rect.y + rect.h * 0.08);
  for (let i = 0; i < 6; i++) {
    await mouseClick(hit.x, hit.y); await sleep(160);
    await mouseClick(blankX, blankY); await sleep(160);
  }
  await sleep(1200);
  check("无竞态 console 错误", badConsole.length === 0, badConsole[0] ?? "");
  check("无 overlay 错误弹窗", (await overlayError()) === null, (await overlayError()) ?? "");

  console.log("\n[F] 水口开关");
  const gateButton = "[...document.querySelectorAll('button')].find(x => /水口标记/.test(x.textContent))";
  const gateState = () => evalJs(`${gateButton}?.getAttribute("aria-pressed")`);
  const initialGateState = await gateState();
  await evalJs(`${gateButton}?.click()`);
  await sleep(300);
  const changedGateState = await gateState();
  check("水口开关响应切换", initialGateState !== undefined && changedGateState !== initialGateState);
  if (changedGateState === "false") {
    await evalJs(`${gateButton}?.click()`);
    await sleep(300);
  }
  // lm01 资产的 gates 为空，有水口数据的型号需单独验证投影位置。
  check("无水口资产不会出现虚假徽标", await gateState() === "true" && (await visibleBadges()) === 0);
  await shot("3d-02-gate-badge");

  console.log("\n[G] 推进步骤与快速点选并发（installed 变化触发重渲染的最恶劣场景）");
  for (let i = 0; i < 4; i++) {
    await mouseClick(hit.x, hit.y); await sleep(150);
    await clickNext();
    await sleep(400);
    await mouseClick(hit.x, hit.y); await sleep(150);
  }
  await sleep(1200);
  check("并发后无竞态错误", badConsole.length === 0, badConsole[0] ?? "");
  check("overlay 仍无错误", (await overlayError()) === null, (await overlayError()) ?? "");
}

console.log("\n[H] 全程 console 清洁度");
check("无其他 console 错误", otherErrors.length === 0, otherErrors.slice(0, 3).join(" | "));

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
