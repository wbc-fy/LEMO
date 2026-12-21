/**
 * ============================================================
 * LEMO 生产 CDP 抽查骨架（模板——每批发版复制此文件填抽查断言）
 * ============================================================
 * 用法（生产地址走环境变量，仓库绝不入生产 IP）：
 *   LEMO_WEB=http://<生产IP>:3000 node scripts/gate/cdp-skeleton.mjs
 *   exit 0 = 全过；exit 1 = 有 FAIL
 *
 * ── 避坑清单（全部生产实证，改断言时别破坏）──
 * ① Edge 启动**默认带全封闭参数**：干净临时 profile + `--disable-extensions`——
 *    第三方扩展 content script 噪音（实测 `getAllPromptList`）会污染 console 断言
 *    （scripts/README.md 2026-10-18 首录，2026-10-21 生产抽查重踩，§八.40③）；
 *    `.shots/edge-profile/` 含敏感数据**禁触**，profile 只用 %TEMP% 独立临时目录，结束后清理
 * ② console 清洁断言先体检再断言（红线2）：`window.next` 存在 = 水合成功，再查 error
 * ③ favicon 404 是既有 backlog：白名单必须按 `entry.url` 过滤——`Log.entryAdded` 的
 *    text 不含 URL（§八.35④）
 * ④ `Runtime.exceptionThrown` 必须抓 `exceptionDetails.exception.description`——
 *    只抓 `.text` 只得「Uncaught (in promise)」丢失真实错误名（§八.40 批次12/13 生产实证）
 * ⑤ 断言与操作分离：点击/导航后 pollUntil 轮询判定，勿同步读 DOM 必假阴性（§2.14）
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WEB = process.env.LEMO_WEB || "http://localhost:3000";
const EDGE_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];
const EDGE = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!EDGE) { console.error("找不到 msedge.exe"); process.exit(2); }
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), "lemo_gate_cdp_"));

let pass = 0, fail = 0, skip = 0;
const t = (name, ok, extra = "") => {
  if (ok === "SKIP") { skip++; console.log(`SKIP | ${name} | ${extra}`); return; }
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${extra ? " | " + extra : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ①全封闭参数：--disable-extensions 必带（getAllPromptList 扩展噪音坑） */
const browser = spawn(EDGE, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${PROFILE}`,
  "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--disable-extensions",
  "--window-size=1280,900", "about:blank",
], { windowsHide: true, stdio: "ignore" });
process.on("exit", () => { try { browser.kill(); } catch {} try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); } catch {} });

/* raw WebSocket CDP（node ≥22 全局 WebSocket，零依赖） */
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
      else if (m.method) this.events.push(m); }); }
  send(method, params = {}) { return new Promise((res, rej) => { const id = ++this.id;
      this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error(method + " timeout")); } }, 30000); }); }
  async eval(expr) { const r = await this.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.value; }
  /* ③favicon 白名单按 entry.url + ④异常抓 exception.description */
  consoleErrors() {
    const out = [];
    for (const e of this.events) {
      if (e.method === "Log.entryAdded" && e.params.entry.level === "error") {
        if ((e.params.entry.url || "").includes("favicon")) continue; // 既有 backlog 白名单
        out.push(String(e.params.entry.text || "").slice(0, 200));
      }
      if (e.method === "Runtime.exceptionThrown") {
        const d = e.params.exceptionDetails || {};
        out.push(String(d.exception?.description || d.text || "").slice(0, 400));
      }
    }
    return out;
  }
}
const wsConnect = (url) => new Promise((res, rej) => { const ws = new WebSocket(url); ws.addEventListener("open", () => res(ws), { once: true }); ws.addEventListener("error", rej, { once: true }); });

async function waitForBrowser() {
  for (let i = 0; i < 40; i++) {
    if (browser.exitCode !== null) break;
    try {
      // 只连接本轮临时 profile 写出的端口与浏览器 ID，禁止复用日常浏览器。
      const [port, endpoint] = fs.readFileSync(path.join(PROFILE, "DevToolsActivePort"), "utf8").split(/\r?\n/);
      if (/^\d+$/.test(port) && /^\/devtools\/browser\/[\da-f-]+$/i.test(endpoint))
        return "ws://127.0.0.1:" + port + endpoint;
    } catch { /* 等待 Edge 写完 */ }
    await sleep(500);
  }
  throw new Error("Edge CDP 未就绪");
}

/** 开新页：先 Runtime/Log enable 再导航（事件不漏），settle 后返回 {cdp,targetId} */
async function openPage(bwsUrl, url, settleMs = 6000) {
  const { targetId } = await new CDP(await wsConnect(bwsUrl)).send("Target.createTarget", { url: "about:blank" });
  const list = await (await fetch("http://127.0.0.1:" + new URL(bwsUrl).port + "/json/list")).json();
  const tgt = list.find((x) => x.id === targetId);
  const cdp = new CDP(await wsConnect(tgt.webSocketDebuggerUrl));
  await cdp.send("Runtime.enable"); await cdp.send("Log.enable");
  await cdp.send("Page.navigate", { url });
  await sleep(settleMs);
  return { cdp, targetId };
}
const closePage = async (bcdp, targetId) => bcdp.send("Target.closeTarget", { targetId }).catch(() => {});
/** ⑤操作判定分离：轮询直到 fn 真值或超时 */
async function pollUntil(fn, { timeoutMs = 10000, stepMs = 500 } = {}) {
  const t0 = Date.now();
  for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() - t0 > timeoutMs) return null; await sleep(stepMs); }
}

async function main() {
  const bwsUrl = await waitForBrowser();
  const bcdp = new CDP(await wsConnect(bwsUrl));
  console.log(`=== 生产 CDP 抽查 WEB=${WEB.replace(/http:\/\//, "").replace(/:\d+$/, ":*")} ===`);

  /* ---- 模板：首页抽查（②水合体检先行 → console 清洁 → 批次断言）---- */
  {
    const { cdp, targetId } = await openPage(bwsUrl, WEB + "/", 8000);
    t("首页 Next 脚本加载", await cdp.eval("performance.getEntriesByType('resource').some(r => r.name.includes('/_next/static/chunks/') && r.responseStatus === 200)"));
    t("首页水合 window.next 存在", await cdp.eval("!!window.next"));
    const errs = cdp.consoleErrors();
    t("首页 console 0 error（favicon 白名单）", errs.length === 0, errs.join(" ;; ").slice(0, 300));
    /* 批次断言示例（批次13 图片三档硬证）：
       const n = await cdp.eval("Array.from(document.querySelectorAll('img')).map(i=>i.src).filter(s=>s.includes('640x0')).length");
       t("列表 img src 含 thumb=640x0", n > 0, `n=${n}`); */
    await closePage(bcdp, targetId);
  }

  /* ---- 模板：登录页（无 demo 明文凭据/演示按钮 + localStorage 空）---- */
  {
    const { cdp, targetId } = await openPage(bwsUrl, WEB + "/login", 6000);
    const body = String(await cdp.eval("document.body.innerText") || "");
    t("登录页无明文凭据", !/demo@lemo\.local|demo12345678/i.test(body));
    t("登录页无演示按钮（isLocalBackend 门控）", !/演示|一键体验/.test(body));
    t("localStorage 无 lemo 会话键", !/lemo|auth/i.test(String(await cdp.eval("JSON.stringify(Object.keys(localStorage))"))));
    const errs = cdp.consoleErrors();
    t("登录页 console 0 error", errs.length === 0, errs.join(" ;; ").slice(0, 300));
    await closePage(bcdp, targetId);
  }

  /* ---- 批次抽查区：未登录直访新路由不崩 / 权限面 / 关键交互（每批填充）---- */

  console.log(`\n=== 生产 CDP 抽查汇总: PASS=${pass} FAIL=${fail} SKIP=${skip} ===`);
  process.exitCode = fail ? 1 : 0;
}

main().catch((e) => { console.error("CDP 抽查异常:", e); process.exitCode = 1; })
  .finally(() => { try { browser.kill(); } catch {} setTimeout(() => { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); process.exit(process.exitCode || 0); }, 300); });
