// 先按同一环境构建 mock 生产包，再运行 node scripts/check-pwa.mjs。
// NEXT_PUBLIC_LEMO_BACKEND=mock，NEXT_PUBLIC_ASSET_PREFIX=http://127.0.0.1:53692。
// 用两个回环主机名复现独立静态域，不连接真实账号、生产服务器或第三方服务。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import next from "next";

const port = 53692;
const local = "http://127.0.0.1:" + port;
const cdn = "http://localhost:" + port;
const config = JSON.parse(readFileSync(".next/required-server-files.json", "utf8")).config;
assert.equal(config.assetPrefix, local, "只允许本机专用构建");
assert.equal(process.env.NEXT_PUBLIC_LEMO_BACKEND, "mock");
Object.assign(process.env, {
  __NEXT_PROCESSED_ENV: "true", NEXT_PUBLIC_ASSET_PREFIX: local,
  NEXT_PUBLIC_POCKETBASE_URL: "http://127.0.0.1:53693", LEMO_PB_SERVER_URL: "http://127.0.0.1:53693",
  LEMO_AGENT_ENABLED: "false", LEMO_SMS_ENABLED: "0", LEMO_KNOWLEDGE_MODE: "off",
});
const app = next({ dev: false, dir: process.cwd(), hostname: "127.0.0.1", port });
const handler = app.getRequestHandler();
const server = createServer((req, res) => {
  if (req.url.startsWith("/_next/static/")) res.setHeader("Access-Control-Allow-Origin", "*");
  return handler(req, res);
});
let browser;
try {
  await app.prepare();
  await new Promise((resolve, reject) => server.on("error", reject).listen(port, "127.0.0.1", resolve));
  browser = await chromium.launch({ headless: true, args: [
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--disable-background-networking",
  ] });
  for (const base of [local, cdn]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "zh-CN" });
    ctx.setDefaultTimeout(15000);
    const bad = [];
    const page = await ctx.newPage();
    page.on("response", res => {
      if (res.url().includes("/_next/static/") && res.status() >= 400) bad.push(res.status());
    });
    await page.goto(base + "/");
    await page.waitForFunction(() => !!window.next);
    assert.equal(await page.locator('link[rel="manifest"]').count(), 1);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.deepEqual(bad, []);
    const session = await ctx.newCDPSession(page);
    await session.send("Network.clearBrowserCache");
    await ctx.setOffline(true);
    const first = await ctx.newPage();
    await first.goto(base + "/");
    await first.getByText("暂时连不上乐模").waitFor();
    await first.close();
    await ctx.setOffline(false);
    await page.goto(base + "/cabinet");
    await page.getByText("入柜", { exact: true }).first().waitFor();
    // 入口在所有依赖之后写入。逐次等待查询结果，避免把尚未完成的 Promise 当作缓存命中。
    const deadline = Date.now() + 15_000;
    while (!await page.evaluate(async () =>
      !!await caches.match("/cabinet", { cacheName: "lemo-cabinet-ui-v2" })
    )) {
      assert.ok(Date.now() < deadline, "展柜离线入口未在 15 秒内准备好");
      await delay(100);
    }
    const stats = await page.evaluate(async () => {
      const urls = (await (await caches.open("lemo-cabinet-ui-v2")).keys()).map(req => req.url);
      return { js: urls.filter(u => u.endsWith(".js")).length, css: urls.filter(u => u.endsWith(".css")).length,
        external: urls.some(u => new URL(u).origin !== location.origin) };
    });
    assert.ok(stats.js && stats.css);
    assert.equal(stats.external, base === cdn);
    await session.send("Network.clearBrowserCache");
    await ctx.setOffline(true);
    await page.close();

    const offline = await ctx.newPage();
    offline.on("requestfailed", req => {
      if (["script", "stylesheet"].includes(req.resourceType())) bad.push(new URL(req.url()).pathname);
    });
    await offline.goto(base + "/", { waitUntil: "domcontentloaded" });
    const banner = offline.getByText(/离线浏览/).first();
    await banner.waitFor();
    assert.deepEqual(bad, []);
    assert.ok(await banner.evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.left + 8, box.bottom - 2));
    }), "头图遮挡提示");
    await offline.locator('nav.lm-bottomnav a[href="/me"]').tap();
    await offline.getByText(/此页面需要联网/).first().waitFor();
    assert.equal(new URL(offline.url()).pathname, "/cabinet");
    // 冷启动时封面可能尚未落盘，展台此时提供「拍照入柜」。
    await offline.getByRole("button", { name: /^(拍照)?入柜$/ }).first().tap();
    await offline.locator("#item-name").fill("离线测试 · 改件");
    await offline.locator(".lm-mpp-file-input").first().setInputFiles("public/demo-parts/mp1.webp");
    await offline.waitForFunction(() => [...document.images].some(img =>
      /^(blob:|data:image)/.test(img.src) && img.naturalWidth === 800));
    await offline.getByRole("button", { name: "保存入库" }).first().tap();
    await offline.getByText(/1 件待上传/).first().waitFor();
    await offline.close();

    const reopened = await ctx.newPage();
    await reopened.goto(base + "/cabinet");
    await reopened.getByText(/1 件待上传/).first().waitFor();
    await reopened.getByText("离线测试 · 改件").first().waitFor();
    await reopened.waitForFunction(() => [...document.images].some(img => img.src.startsWith("blob:") && img.naturalWidth === 800));
    await ctx.setOffline(false);
    await reopened.waitForFunction(() => !localStorage.getItem("lemo.cabinet.outbox"));
    await reopened.getByText("离线测试 · 改件").first().waitFor();
    await ctx.close();
    console.log("离线回归通过", base, stats);
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await app.close();
}
