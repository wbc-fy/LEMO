import { expect, test } from "../support/fixtures";

test("直达和刷新保留档案首屏，接管后只挂载一组报价和评论", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const reload of [false, true]) {
    const response = reload ? await page.reload() : await page.goto("/kits/gallerykit00001#lm-comments");
    expect(response?.ok()).toBe(true);
    const html = await response!.text();
    expect(html).toContain("<h1>图库测试机甲</h1>");
    expect(html).not.toContain('id="kit-prices"');
    expect(html).not.toContain('id="lm-comments"');
    await page.waitForFunction(() => "next" in window);
    await expect(page.locator("#lm-comments")).toHaveCount(1);
    await expect(page.locator("#lm-comments")).toBeInViewport();
    await expect(page.locator("#kit-prices")).toHaveCount(1);
    await expect(page.locator(".lm-product h1")).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

// 本地性能对照可显式运行三轮，常规回归只跑一轮。
for (const round of process.env.KIT_PERF_ROUNDS === "3" ? [1, 2, 3] : [1])
test("模型库两页往返复用公开档案，搜索后仍可打开正确详情 · " + round, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const chunks: number[] = [];
  const reads: string[] = [];
  page.on("response", res => {
    if (res.url().includes("/_next/static/chunks/")) chunks.push(res.status());
  });
  page.on("request", req => {
    const url = new URL(req.url());
    const filter = url.searchParams.get("filter");
    if (url.pathname === "/api/collections/kits/records" && filter?.startsWith("id=") && !url.searchParams.has("fields")) reads.push(filter);
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {offline:false, latency:150, downloadThroughput:-1, uploadThroughput:-1});
  await page.goto("/kits");
  await page.waitForFunction(() => "next" in window);
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.every(code => code === 200)).toBe(true);
  const cards = page.locator(".lm-library-open");
  await expect(cards).toHaveCount(30);
  await page.getByRole("button", { name: "加载更多", exact: true }).click();
  await expect(cards).toHaveCount(60);
  const card = cards.nth(38);
  await card.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const href = await card.getAttribute("href");
  const title = await card.locator(".lm-library-copy strong").textContent();
  const before = reads.length;
  const start = Date.now();
  await card.click();
  await expect(page.locator(".lm-product h1")).toHaveText(title!);
  const detail = Date.now();
  const opened = reads.length;
  await page.goBack();
  await expect(cards).toHaveCount(60);
  await expect(card).toHaveAttribute("href", href!);
  console.log("模型库往返", { detailMs: detail-start, backMs: Date.now()-detail, before, opened, returned:reads.length });
  // 同款交流复用公开档案，后退不重拉两页。
  expect(before).toBe(2);
  expect(reads.length).toBe(before);
  await page.getByRole("button", { name: "搜索模型", exact: true }).click();
  const input = page.locator(".lm-search-page input");
  const query = Date.now();
  await input.fill("御姐鸡娘");
  const result = page.locator('.lm-search-page__kits a[href="/kits/gallerykit00001"]');
  await expect(result).toBeVisible();
  const found = Date.now();
  await result.click();
  await expect(page.locator(".lm-product h1")).toBeVisible();
  await expect(page).toHaveURL(/\/kits\/gallerykit00001$/);
  expect(reads.length).toBe(before);
  console.log("模型搜索", { searchMs: found-query, detailMs: Date.now()-found });
});

test("模型库在页面脚本执行前加载公开目录，首屏只读一次且无需再等译名", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", req => {
    const url = new URL(req.url());
    if (url.pathname === "/api/search/kits" || url.pathname === "/api/kit-titles") {
      calls.push(req.method() + " " + url.pathname + url.search);
    }
  });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let scripts = 0;
  await page.route(/\/chunks\/app\/kits\/page-[^/]+\.js(?:\?|$)/, async route => {
    scripts++;
    await held;
    await route.fallback();
  });
  try {
    await page.goto("/kits", { waitUntil: "commit" });
    await expect.poll(() => scripts).toBeGreaterThan(0);
    await expect.poll(() => calls).toEqual(["GET /api/search/kits?catalog=1"]);
    await expect(page.locator(".lm-library-open")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator(".lm-library-open")).toHaveCount(30);
  expect(calls).toEqual(["GET /api/search/kits?catalog=1"]);
  calls.length = 0;
  await page.goto("/kits?trend=1");
  await expect(page.locator(".lm-library-open")).toHaveCount(1);
  expect(calls).not.toContain("GET /api/search/kits?catalog=1");
});
