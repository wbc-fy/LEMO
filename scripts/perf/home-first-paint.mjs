/**
 * 首页首屏性能测量（生产构建 + 真实 Chromium + 移动端节流）。
 *
 * 用途：在**同一环境、同一口径**下比较优化前后首页的首屏代价，产出可复现的
 * 量化数据（TTFB / FCP / LCP / TBT / 主线程耗时 / 传输字节 / 请求条数）。
 *
 * 口径（改动前后必须完全一致）：
 *  - 生产构建（next build + next start），不是 next dev；
 *  - Chromium 移动端仿真（iPhone 13：390×844、DPR 3、触屏），CPU 4× 节流；
 *  - 冷缓存 = 全新浏览器上下文的首个导航（真实首访：无 HTTP 缓存、无连接复用）；
 *  - 暖缓存 = 同一上下文里的第二次导航（静态资源命中 HTTP 缓存）；
 *  - 游客 = localStorage `lemo.auth.choice=out`（显式登出，不自动登录演示账号）；
 *  - 登录 = 直接向 PocketBase 换取真实会话并写入 `lemo.pb.auth`（与 App 的
 *    AsyncAuthStore 持久化格式一致），`lemo.auth.choice=user`。
 *
 * 输出：JSON（每轮原始数据 + 中位数）+ 终端 markdown 摘要。
 *
 * 用法：
 *   node scripts/perf/home-first-paint.mjs \
 *     --base-url http://127.0.0.1:13200 \
 *     --pb-url http://10.0.0.2:18090 \
 *     --label baseline --runs 5 \
 *     --out perf/home-baseline.json
 *
 * 说明：本脚本不启动/停止服务器；先 `npm run build` 再 `next start`，
 * 见 scripts/perf/README.md 的三步流程。
 */
import { chromium, devices } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

/* ---------------- 参数 ---------------- */

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const BASE_URL = arg("base-url", "http://127.0.0.1:13200");
/* A/B 交替模式：同一轮里依次测 base-url 与 pair-url，把机器负载摊到两边，
   避免「先测的一套赶上 CPU 高峰」把差异算到代码头上（2026-12-07 实测踩过）。 */
const PAIR_URL = arg("pair-url", "");
const PB_URL = arg("pb-url", "http://127.0.0.1:8090");
const LABEL = arg("label", "run");
const RUNS = Number(arg("runs", "5"));
const CPU_RATE = Number(arg("cpu", "4"));
const OUT = arg("out", "");
const NETWORK = arg("network", "none"); // none | fast3g
const AUTH_ONLY = arg("auth", "both"); // both | guest | user

/* 移动端 Fast 3G（Chrome DevTools 预设）：1.6Mbps ↓ / 750Kbps ↑ / 150ms RTT */
const NET_PROFILES = {
  none: null,
  fast3g: {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  },
};

/* ---------------- 认证 ---------------- */

async function fetchAuth() {
  const res = await fetch(`${PB_URL}/api/collections/users/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: "demo@lemo.local", password: "demo12345678" }),
  });
  if (!res.ok) throw new Error(`演示账号登录失败：HTTP ${res.status} ${await res.text()}`);
  const data = await res.json();
  // 与 pocketbase SDK AsyncAuthStore 的持久化格式一致
  return JSON.stringify({ token: data.token, record: data.record });
}

/* ---------------- 页面内采集器 ---------------- */

const INIT_SCRIPT = ({ choice, auth }) => {
  try {
    window.localStorage.setItem("lemo.auth.choice", choice);
    if (auth) window.localStorage.setItem("lemo.pb.auth", auth);
    else window.localStorage.removeItem("lemo.pb.auth");
  } catch {
    /* about:blank 等不透明源：忽略 */
  }
  window.__perf = { lcp: 0, fcp: 0, cls: 0, longTasks: [], shifts: 0 };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.startTime > window.__perf.lcp) window.__perf.lcp = entry.startTime;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") window.__perf.fcp = entry.startTime;
      }
    }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__perf.longTasks.push({ start: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: "longtask", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          window.__perf.cls += entry.value;
          window.__perf.shifts += 1;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {
    /* 老浏览器不支持 longtask 时其余指标仍可用 */
  }
};

/* ---------------- 单次导航测量 ---------------- */

async function measureNavigation(page, client, cacheState, baseUrl) {
  const requests = new Map();
  let docTs = null;
  const onRequest = (e) => {
    if (!docTs && e.type === "Document" && e.request.url.startsWith(baseUrl)) docTs = e.timestamp;
    requests.set(e.requestId, {
      url: e.request.url,
      method: e.request.method,
      type: e.type || "Other",
      status: 0,
      fromCache: false,
      bytes: 0,
      failed: false,
      t: docTs ? (e.timestamp - docTs) * 1000 : 0,
    });
  };
  const onResponse = (e) => {
    const row = requests.get(e.requestId);
    if (!row) return;
    row.status = e.response.status;
    row.fromCache = Boolean(e.response.fromDiskCache || e.response.fromMemoryCache);
    row.mimeType = e.response.mimeType;
    const cacheHeader = e.response.headers?.["x-nextjs-cache"];
    if (cacheHeader) row.nextCache = cacheHeader;
  };
  const onFinished = (e) => {
    const row = requests.get(e.requestId);
    if (row) row.bytes = e.encodedDataLength;
  };
  const onFailed = (e) => {
    const row = requests.get(e.requestId);
    if (row) row.failed = true;
  };
  client.on("Network.requestWillBeSent", onRequest);
  client.on("Network.responseReceived", onResponse);
  client.on("Network.loadingFinished", onFinished);
  client.on("Network.loadingFailed", onFailed);

  const perfBefore = await client.send("Performance.getMetrics");
  requests.clear();

  const nav = await page.goto(`${baseUrl}/`, { waitUntil: "load", timeout: 90_000 });
  const docHeaders = nav ? nav.headers() : {};

  // 等 LCP 稳定 + 长任务收敛（不依赖固定 sleep 的替代：load 后再等 1.5s 且要求网络静默）
  await page.waitForLoadState("load");
  /* 用 100ms 轮询而不是默认的 rAF：后台/被遮挡的页面 rAF 会被节流甚至暂停，
     曾出现 performance.now() 早已 >500 却等满 5s 超时（2026-12-07 本机实测）。 */
  await page.waitForFunction(() => performance.now() > 500, null, { timeout: 5_000, polling: 100 });
  await page.waitForTimeout(1_500);

  const perfAfter = await client.send("Performance.getMetrics");
  const metric = (name, list) => list.find((m) => m.name === name)?.value ?? 0;
  const before = Object.fromEntries(perfBefore.metrics.map((m) => [m.name, m.value]));
  const after = Object.fromEntries(perfAfter.metrics.map((m) => [m.name, m.value]));
  const delta = (name) => Math.max(0, (after[name] ?? 0) - (before[name] ?? 0));

  const perf = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] || {};
    const marker = window.__perf || { lcp: 0, fcp: 0, cls: 0, longTasks: [] };
    const longTasks = marker.longTasks || [];
    return {
      nav: {
        type: navigation.type ?? "unknown",
        ttfb: navigation.responseStart ?? 0,
        responseEnd: navigation.responseEnd ?? 0,
        domInteractive: navigation.domInteractive ?? 0,
        dcl: navigation.domContentLoadedEventEnd ?? 0,
        load: navigation.loadEventEnd ?? 0,
        transferSize: navigation.transferSize ?? 0,
        encodedBodySize: navigation.encodedBodySize ?? 0,
      },
      fcp: marker.fcp ?? 0,
      lcp: marker.lcp ?? 0,
      cls: marker.cls ?? 0,
      shifts: marker.shifts ?? 0,
      longTasks,
      tbt: longTasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
      longestTask: longTasks.reduce((max, t) => Math.max(max, t.duration), 0),
      longTaskCount: longTasks.length,
      noteCards: document.querySelectorAll(".lm-note").length,
      forumRows: document.querySelectorAll("#lm-panel-forum .lm-postrow").length,
      officialCards: document.querySelectorAll("#lm-panel-official .lm-card").length,
      mascotImgs: document.querySelectorAll(".lm-mascot__img").length,
      domNodes: document.getElementsByTagName("*").length,
    };
  });

  const rows = [...requests.values()];
  const sum = (predicate) => rows.filter(predicate).reduce((s, r) => s + r.bytes, 0);
  const count = (predicate) => rows.filter(predicate).length;
  const isScript = (r) => r.type === "Script" || /\.js(\?|$)/.test(r.url);
  const isImage = (r) => r.type === "Image" || /\.(webp|png|jpe?g|avif|gif)(\?|$)/i.test(r.url);
  const isXhr = (r) => r.type === "Fetch" || r.type === "XHR";
  const isRsc = (r) => r.url.includes("_rsc=") || r.url.includes("RSC");
  const postLinkPrefetch = (r) => /\/posts\/[^/]+/.test(r.url) && isRsc(r);
  /* 首屏关键窗口 = 文档 load 事件之前**发起**的请求。load 之后才启动的预取/装饰
     资源不算进首屏，否则「把预取延后」会被误读成「总字节没变」（2026-12-07 实测
     踩过：4 条一级导航预取 + 路由 chunk 在 load 后 1s 内完成，全量口径看不出收益）。 */
  const startedBeforeLoad = (r) => r.t <= perf.nav.load;

  return {
    cacheState,
    doc: {
      status: nav?.status() ?? 0,
      nextCache: docHeaders["x-nextjs-cache"] ?? null,
      cacheControl: docHeaders["cache-control"] ?? null,
      contentEncoding: docHeaders["content-encoding"] ?? null,
    },
    ...perf,
    purpose: {
      jsBytes: sum(isScript),
      imgBytes: sum(isImage),
      xhrBytes: sum(isXhr),
      totalBytes: sum(() => true),
    },
    /* load 之前发起的请求（首屏关键窗口，不含 load 后的预取/装饰资源） */
    early: {
      jsBytes: sum((r) => isScript(r) && startedBeforeLoad(r)),
      imgBytes: sum((r) => isImage(r) && startedBeforeLoad(r)),
      totalBytes: sum(startedBeforeLoad),
      requests: count(startedBeforeLoad),
      scripts: count((r) => isScript(r) && startedBeforeLoad(r)),
      rsc: count((r) => isRsc(r) && startedBeforeLoad(r)),
      postPrefetch: count((r) => postLinkPrefetch(r) && startedBeforeLoad(r)),
    },
    requests: {
      total: rows.length,
      scripts: count(isScript),
      images: count(isImage),
      xhr: count(isXhr),
      rsc: count(isRsc),
      postPrefetch: count(postLinkPrefetch),
      failed: count((r) => r.failed),
      fromCache: count((r) => r.fromCache),
    },
    mainThread: {
      taskMs: delta("TaskDuration") * 1000,
      scriptMs: delta("ScriptDuration") * 1000,
      layoutMs: delta("LayoutDuration") * 1000,
      styleMs: delta("RecalcStyleDuration") * 1000,
    },
    requestLog: rows.map((r) => ({
      url: r.url.replace(baseUrl, "").replace(PB_URL, "pb:"),
      type: r.type,
      status: r.status,
      bytes: r.bytes,
      fromCache: r.fromCache,
      t: Math.round(r.t),
    })),
  };
}

/* ---------------- 主流程 ---------------- */

/**
 * 把服务端 ISR 缓存稳定到 HIT：`revalidate=60` 的静态页在过期后第一个请求会
 * 先服务 STALE 再触发后台重渲染，TTFB 会被重渲染成本污染。每轮测量前先
 * 打到 HIT，冷/暖两个口径比的才是「浏览器缓存」而不是「恰好赶上重验证」。
 * 记录首次（STALE）与稳定（HIT）TTFB，单独作为服务端重验证成本上报。
 */
async function prepareServer(baseUrl) {
  const probe = async () => {
    const started = performance.now();
    const res = await fetch(`${baseUrl}/`, { headers: { "accept-encoding": "gzip" } });
    await res.arrayBuffer();
    return { ttfb: Math.round(performance.now() - started), cache: res.headers.get("x-nextjs-cache") };
  };
  const first = await probe();
  let last = first;
  for (let i = 0; i < 5 && last.cache !== "HIT"; i++) last = await probe();
  return { first, settled: last };
}

const median = (xs) => {
  const sorted = [...xs].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function summarize(rows) {
  const pick = (row, path) => path.split(".").reduce((o, k) => o?.[k], row);
  const fields = [
    ["TTFB", "nav.ttfb"],
    ["FCP", "fcp"],
    ["LCP", "lcp"],
    ["TBT", "tbt"],
    ["最长任务", "longestTask"],
    ["DCL", "nav.dcl"],
    ["load", "nav.load"],
    ["主线程任务", "mainThread.taskMs"],
    ["脚本执行", "mainThread.scriptMs"],
    ["布局", "mainThread.layoutMs"],
    ["样式重算", "mainThread.styleMs"],
    ["CLS", "cls"],
    ["JS 字节", "purpose.jsBytes"],
    ["图片字节", "purpose.imgBytes"],
    ["总字节", "purpose.totalBytes"],
    ["首屏 JS（load 前）", "early.jsBytes"],
    ["首屏图片（load 前）", "early.imgBytes"],
    ["首屏请求（load 前）", "early.requests"],
    ["首屏 RSC（load 前）", "early.rsc"],
    ["请求数", "requests.total"],
    ["脚本请求", "requests.scripts"],
    ["RSC 请求", "requests.rsc"],
    ["帖卡预取", "requests.postPrefetch"],
    ["缓存命中", "requests.fromCache"],
    ["DOM 节点", "domNodes"],
  ];
  return Object.fromEntries(
    fields.map(([label, path]) => [label, Math.round(median(rows.map((r) => Number(pick(r, path)) || 0)))])
  );
}

const variants = PAIR_URL
  ? [
      { key: "a", url: BASE_URL },
      { key: "b", url: PAIR_URL },
    ]
  : [{ key: "", url: BASE_URL }];
const label = (variant) => (variant.key ? `${variant.key}:` : "");

async function main() {
  const network = NETWORK === "none" ? null : NET_PROFILES[NETWORK];
  if (NETWORK !== "none" && !network) throw new Error(`未知 --network=${NETWORK}`);
  for (const variant of variants) {
    const server = await prepareServer(variant.url);
    console.log(
      `[perf] 服务端缓存 ${label(variant) || "base"}：首探 ${server.first.ttfb}ms (${server.first.cache}) → ` +
        `稳定 ${server.settled.ttfb}ms (${server.settled.cache})`,
    );
  }
  const authModes = AUTH_ONLY === "both" ? ["guest", "user"] : [AUTH_ONLY];
  const authPayloads = {};
  for (const mode of authModes) authPayloads[mode] = mode === "user" ? await fetchAuth() : null;

  const browser = await chromium.launch({ headless: true });
  const results = [];
  const serverProbes = [];
  try {
    for (const authMode of authModes) {
      for (let run = 0; run < RUNS; run++) {
        /* A/B 交替：同一轮内先 A 后 B，下一轮对调顺序，进一步抵消负载漂移 */
        const ordered = run % 2 === 0 ? variants : [...variants].reverse();
        for (const variant of ordered) {
          const probe = await prepareServer(variant.url);
          serverProbes.push({ variant: variant.key, ...probe });
          const context = await browser.newContext({
            ...devices["iPhone 13"],
            locale: "zh-CN",
            timezoneId: "Asia/Shanghai",
            serviceWorkers: "block",
            reducedMotion: "no-preference",
          });
          await context.addInitScript(INIT_SCRIPT, {
            choice: authMode === "user" ? "user" : "out",
            auth: authPayloads[authMode],
          });
          const page = await context.newPage();
          const client = await context.newCDPSession(page);
          await client.send("Network.enable");
          await client.send("Performance.enable");
          await client.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
          if (network) await client.send("Network.emulateNetworkConditions", network);

          const cold = await measureNavigation(page, client, "cold", variant.url);
          await page.close();
          /* 暖缓存 = 同上下文里的新文档（共享 HTTP 缓存），而不是对同一页 reload：
             后者在 Chromium 里可能走 bfcache/同渲染进程，脚本根本不执行，TBT 会假性归零。 */
          const warmPage = await context.newPage();
          const warmClient = await context.newCDPSession(warmPage);
          await warmClient.send("Network.enable");
          await warmClient.send("Performance.enable");
          await warmClient.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
          if (network) await warmClient.send("Network.emulateNetworkConditions", network);
          const warm = await measureNavigation(warmPage, warmClient, "warm", variant.url);
          results.push({ variant: variant.key, auth: authMode, run, cold, warm });
          console.log(
            `[perf] ${LABEL} ${label(variant)}${authMode} run ${run + 1}/${RUNS} ` +
              `cold LCP=${Math.round(cold.lcp)} TBT=${Math.round(cold.tbt)} js=${Math.round(cold.purpose.jsBytes / 1024)}KB | ` +
              `warm LCP=${Math.round(warm.lcp)} TBT=${Math.round(warm.tbt)}`,
          );
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  const report = {
    label: LABEL,
    baseUrl: BASE_URL,
    pairUrl: PAIR_URL || null,
    pbUrl: PB_URL,
    cpuRate: CPU_RATE,
    network: NETWORK,
    runs: RUNS,
    serverProbes,
    results,
  };
  for (const variant of variants) {
    for (const authMode of authModes) {
      for (const cacheState of ["cold", "warm"]) {
        report.summary = report.summary || {};
        report.summary[`${label(variant)}${authMode}-${cacheState}`] = summarize(
          results.filter((r) => r.variant === variant.key && r.auth === authMode).map((r) => r[cacheState]),
        );
      }
    }
  }

  if (OUT) {
    const file = resolve(OUT);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(report, null, 2), "utf8");
    console.log(`[perf] 原始数据已写入 ${file}`);
  }

  console.log("\n| 场景 | TTFB | FCP | LCP | TBT | 主线程 | 脚本 | JS | 首屏JS | 图片 | 请求 | 首屏RSC | 帖卡预取 |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const [key, s] of Object.entries(report.summary)) {
    console.log(
      `| ${key} | ${s["TTFB"]} | ${s["FCP"]} | ${s["LCP"]} | ${s["TBT"]} | ${s["主线程任务"]} | ${s["脚本执行"]} | ` +
        `${Math.round(s["JS 字节"] / 1024)}KB | ${Math.round(s["首屏 JS（load 前）"] / 1024)}KB | ` +
        `${Math.round(s["图片字节"] / 1024)}KB | ${s["请求数"]} | ${s["首屏 RSC（load 前）"]} | ${s["帖卡预取"]} |`,
    );
  }
}

main().catch((error) => {
  console.error(`[perf] 失败：${error?.stack || error}`);
  process.exitCode = 1;
});
