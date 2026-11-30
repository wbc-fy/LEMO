/**
 * 真实页面验收（C 字段投影 on/off）：
 *   - 首页 SSR HTML 字节（解码后 / Content-Encoding）
 *   - 论坛 tab 的 20 张卡片字段（标题/href/封面/头像）
 *   - 点击「加载更多」的浏览器接收字节（CDP encodedDataLength）与列表显示耗时
 * 用法：node bench/page-acceptance.mjs --label off --out results/projection/page-off.json
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const labDir = fileURLToPath(new URL("../", import.meta.url));
const args = parseArgs(process.argv.slice(2));
const url = args.url ?? "http://127.0.0.1:3100/";
const label = args.label ?? "off";
const out = resolve(labDir, args.out ?? `results/projection/page-${label}.json`);
const port = Number(args.port ?? 9333);
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const profile = await mkdtemp(join(tmpdir(), "lemo-page-"));
const browser = spawn(edge, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--window-size=1280,900",
  "about:blank",
], { stdio: "ignore" });

const result = { label, url, generatedAt: new Date().toISOString(), screenshot: null };
try {
  await waitHttp(`http://127.0.0.1:${port}/json/version`, 20000);
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((x) => x.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  };
  const waitFor = async (expression, timeout = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await evaluate(expression)) return Date.now() - t0;
      await sleep(100);
    }
    throw new Error(`waitFor timeout: ${expression}`);
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Log.enable");

  // SSR HTML（独立请求，记录解码字节与 Content-Encoding）
  const ssr = await fetch(url);
  const htmlBuf = Buffer.from(await ssr.arrayBuffer());
  result.ssr = {
    status: ssr.status,
    bytes: htmlBuf.length,
    contentEncoding: ssr.headers.get("content-encoding") ?? "identity",
    contentLength: ssr.headers.get("content-length"),
  };

  await send("Page.navigate", { url });
  await waitFor("document.readyState === 'complete'", 30000);
  await sleep(800);

  const tab = await evaluate(`(() => {
    const el = [...document.querySelectorAll('[role="tab"]')].find((x) => (x.textContent || '').includes('论坛'));
    if (!el) return false;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.click();
    return true;
  })()`);
  result.forumTab = tab;
  result.tabState = await evaluate(`[...document.querySelectorAll('[role="tab"]')].map((x) => ({ text: x.textContent.trim(), selected: x.getAttribute("aria-selected"), state: x.getAttribute("data-state"), hidden: x.hidden }))`);
  result.buttons = await evaluate(`[...document.querySelectorAll("button")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()).filter(Boolean).slice(0, 30)`);
  await sleep(800);

  const cardExpr = `(() => [...document.querySelectorAll('.lm-postrow')].slice(0, 20).map((a) => {
    const title = a.querySelector('.lm-postrow__title');
    const thumb = a.querySelector('.lm-postrow__thumb');
    const img = thumb && thumb.querySelector('img');
    const av = a.querySelector('.lm-postrow__avatar img');
    return {
      href: a.getAttribute('href'),
      title: title ? title.textContent.trim() : '',
      cover: img ? img.getAttribute('src') : (thumb ? thumb.getAttribute('style') || thumb.getAttribute('class') : ''),
      avatar: av ? av.getAttribute('src') : '',
      text: (a.innerText || '').replace(/\\s+/g, ' ').slice(0, 120),
    };
  }))()`;
  result.cardsBefore = await evaluate(cardExpr);
  result.countBefore = result.cardsBefore.length;
  result.domCountBefore = await evaluate("document.querySelectorAll('.lm-postrow').length");

  // 记录点击前的资源请求数
  const netBefore = events.filter((e) => e.method === "Network.loadingFinished").length;
  const t0 = Date.now();
  const clicked = await evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('加载更多'));
    if (!b) return false;
    b.click();
    return true;
  })()`);
  result.loadMoreClicked = clicked;
  let loadMoreMs = null;
  if (clicked) {
    loadMoreMs = await waitFor(`document.querySelectorAll('.lm-postrow').length > ${result.domCountBefore}`, 20000);
  }
  await sleep(1000);
  result.loadMoreMs = loadMoreMs;
  result.cardsAfter = await evaluate(cardExpr);
  result.countAfter = result.cardsAfter.length;
  result.domCountAfter = await evaluate("document.querySelectorAll('.lm-postrow').length");
  result.cardsPage2 = await evaluate(cardExpr.replace("slice(0, 20)", "slice(20, 40)"));

  // 组装网络：requestId -> url / 状态 / 接收字节
  const req = new Map();
  for (const e of events) {
    if (e.method === "Network.requestWillBeSent") {
      req.set(e.params.requestId, { url: e.params.request.url, method: e.params.request.method });
    } else if (e.method === "Network.responseReceived") {
      const r = req.get(e.params.requestId);
      if (r) { r.status = e.params.response.status; r.mime = e.params.response.mimeType; }
    } else if (e.method === "Network.loadingFinished") {
      const r = req.get(e.params.requestId);
      if (r) r.encodedDataLength = e.params.encodedDataLength;
    }
  }
  const pbReqs = [...req.values()].filter((r) => /\/api\/collections\/(posts|users)\/records/.test(r.url));
  const afterClick = pbReqs.slice(-4);
  result.pbRequests = pbReqs.map((r) => ({ url: r.url, status: r.status, bytes: r.encodedDataLength }));
  result.loadMoreBytes = afterClick.reduce((a, r) => a + (r.encodedDataLength ?? 0), 0);
  result.resourceTiming = await evaluate(`performance.getEntriesByType('resource')
    .filter((e) => /\\/api\\/collections\\/(posts|users)\\/records/.test(e.name))
    .slice(-4).map((e) => ({ name: e.name.replace(/filter=.*/, 'filter=…'), transferSize: e.transferSize, decodedBodySize: e.decodedBodySize }))`);
  result.exceptions = events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.text);
  result.logs = events.filter((e) => e.method === "Log.entryAdded").map((e) => e.params.entry.text).slice(0, 10);

  const shot = await send("Page.captureScreenshot", { format: "png" });
  const shotPath = out.replace(/\.json$/, ".png");
  await mkdir(dirname(shotPath), { recursive: true });
  await writeFile(shotPath, Buffer.from(shot.data, "base64"));
  result.screenshot = shotPath;

  ws.close();
} catch (e) {
  result.error = String(e);
} finally {
  browser.kill("SIGTERM");
  await sleep(800);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  label: result.label,
  ssr: result.ssr,
  forumTab: result.forumTab,
  countBefore: result.countBefore,
  countAfter: result.countAfter,
  domCountAfter: result.domCountAfter,
  loadMoreMs: result.loadMoreMs,
  loadMoreClicked: result.loadMoreClicked,
  loadMoreBytes: result.loadMoreBytes,
  pbRequests: result.pbRequests,
  exceptions: result.exceptions,
  error: result.error,
  out,
}, null, 2));

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function waitHttp(url, timeout) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if ((await fetch(url)).ok) return; } catch { }
    await sleep(200);
  }
  throw new Error(`waitHttp timeout ${url}`);
}
function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  return res;
}



