import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

// 普通规格禁用 SW。这里另开独立无头进程，保留同一临时配置，连 SW 发出的请求也限定为本轮回环地址。
test("展柜断网冷启动只恢复本人编辑稿，联网核验失败不进入展柜", async ({ playwright }) => {
  test.setTimeout(130_000);
  const baseURL = process.env.E2E_BASE_URL!;
  const origins = [baseURL, process.env.E2E_PB_URL!];
  for (const url of origins) expect(new URL(url).hostname).toBe("127.0.0.1");
  // 独立静态域的生产构建也只允许本轮指定的本机回环端口。
  const assets = process.env.E2E_CABINET_STATIC_ORIGIN || baseURL;
  if (assets !== baseURL) {
    expect(assets).toMatch(/^http:\/\/localhost:\d+$/);
    origins.push(assets);
  }
  const profile = await mkdtemp(join(tmpdir(), "lemo-cold-"));
  const name = "冷启动编辑藏品" + Date.now();
  const note = "断网前后保留文字和九张不同照片";
  let context: BrowserContext | undefined;
  let offline = false, deny = false, writes = 0;
  const errors: string[] = [];
  async function start(disconnected: boolean): Promise<Page> {
    if (context) {
      // 排除浏览器自身的 HTTP 缓存，只保留工作线程、授权记录和本机草稿。
      const cdp = await context.newCDPSession(context.pages()[0]);
      await cdp.send("Network.clearBrowserCache");
      await context.close();
    }
    offline = disconnected;
    const ctx = context = await playwright.chromium.launchPersistentContext(profile, {
      headless: true, baseURL, offline, viewport: { width: 390, height: 844 }, serviceWorkers: "allow",
      args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
    });
    await ctx.routeWebSocket("**/*", socket => socket.close());
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      const cdn = assets !== baseURL && url.origin === assets;
      const staticPath = url.pathname.startsWith("/_next/static/") || /^\/(cabinet|mascot)\/[\w-]+\.(svg|webp)$/.test(url.pathname);
      if (!origins.includes(url.origin) || (cdn && (req.method() !== "GET" || !staticPath))) {
        errors.push(url.hostname + (cdn ? url.pathname : ""));
        return route.abort("blockedbyclient");
      }
      if (/\/owned_models\/records/.test(url.pathname) && !["GET", "OPTIONS"].includes(req.method())) writes++;
      if (offline) return route.abort("internetdisconnected");
      if (deny && url.pathname === "/api/lemo/youth" && req.method() === "POST") {
        return route.fulfill({ status: 403, headers: { "access-control-allow-origin": baseURL }, json: {} });
      }
      return route.continue();
    });
    const page = ctx.pages()[0] ?? await ctx.newPage();
    page.on("pageerror", e => errors.push(e.name + " " + e.message.slice(0, 70)));
    return page;
  }
  try {
    let page = await start(false);
    await loginAs(page, state.accounts.raceOld);
    await page.goto("/cabinet");
    await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
    await page.locator("#item-name").fill(name);
    await page.getByRole("button", { name: "保存入库", exact: true }).click();
    await expect(page.locator("#item-name")).toBeHidden();
    await page.reload();
    // 页面重载可能恰好中断上次准备，等到同一批缓存中外壳和静态依赖都已落盘。
    await expect.poll(() => page.evaluate(async origin => {
      const cache = await caches.open("lemo-cabinet-ui-v2");
      const urls = (await cache.keys()).map(req => req.url);
      const assets = urls.filter(url => url.startsWith(origin + "/_next/static/"));
      return "next" in window && !!navigator.serviceWorker.controller &&
        !!localStorage.getItem("lemo.cabinet.localCheck.v1") &&
        urls.includes(location.origin + "/cabinet") && urls.length === assets.length + 1 &&
        assets.some(url => url.endsWith(".js")) && assets.some(url => url.endsWith(".css"));
    }, assets), { timeout: 30_000 }).toBe(true);
    await page.getByRole("button", { name: "补充照片 " + name, exact: true }).click();
    writes = 0;
    offline = true;
    await page.context().setOffline(true);
    await page.locator("#item-note").fill(note);
    const files = ["cabinet/gt", "cabinet/blue", "cabinet/comet", "cabinet/samurai", "demo-parts/mp1",
      "demo-parts/mp2", "demo-parts/mp3", "toolbox/lm01-preview", "mascot/idle"];
    await page.locator("input.lm-mpp-file-input").first().setInputFiles(files.map(f => "public/" + f + ".webp"));
    const thumbs = () => page.locator(".lm-mpp-thumb");
    const photos = () => thumbs().locator("img").evaluateAll(images => images.map(img => img.getAttribute("src")));
    await expect(thumbs()).toHaveCount(9);
    await thumbs().nth(6).click();
    await expect(thumbs().nth(6)).toHaveAttribute("aria-pressed", "true");
    const before = await photos();
    expect(new Set(before).size).toBe(9);
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    await expect(page.locator(".lm-toast").filter({ hasText: "文字和照片已存本机" })).toBeVisible();

    page = await start(true);
    const response = await page.goto("/");
    expect(new URL(page.url()).pathname).toBe("/cabinet");
    expect(response?.fromServiceWorker()).toBe(true);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await page.getByRole("button", { name: "编辑 " + name, exact: true }).click();
    await page.getByRole("button", { name: "恢复图文草稿" }).click();
    await expect(page.locator("#item-note")).toHaveValue(note);
    await expect(thumbs()).toHaveCount(9);
    expect(await photos()).toEqual(before);
    await expect(thumbs().nth(6)).toHaveAttribute("aria-pressed", "true");
    await page.locator("#item-note").fill(note + "，继续写");
    await page.getByRole("button", { name: "存到本机", exact: true }).click();
    await expect(page.locator(".lm-toast").filter({ hasText: "文字和照片已存本机" })).toBeVisible();

    deny = true;
    offline = false;
    await page.context().setOffline(false);
    await expect(page.getByText("无法确认保护状态", { exact: false }).first()).toBeVisible();
    await expect(page.locator("#item-note")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("lemo.cabinet.localCheck.v1"))).toBeNull();
    page = await start(true);
    await page.goto("/cabinet");
    await expect(page.getByText("需要联网确认账号保护状态")).toBeVisible();
    await expect(page.getByText(name, { exact: false })).toHaveCount(0);
    deny = false;
    offline = false;
    await page.context().setOffline(false);
    await page.getByRole("button", { name: "补充照片 " + name, exact: true }).click();
    await page.getByRole("button", { name: "恢复图文草稿" }).click();
    await expect(page.locator("#item-note")).toHaveValue(note + "，继续写");
    await expect(thumbs().nth(6)).toHaveAttribute("aria-pressed", "true");
    expect(await photos()).toEqual(before);
    expect(writes).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
