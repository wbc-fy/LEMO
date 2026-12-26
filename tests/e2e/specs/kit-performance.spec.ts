import { expect, test } from "../support/fixtures";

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
