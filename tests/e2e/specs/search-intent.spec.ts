import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";
import { pbRouteMatcher } from "../support/pb-route";

const quoteRoute = pbRouteMatcher("/api/collections/kit_prices/records");
const search = (keyword: string) => "/search?q=" + encodeURIComponent(keyword);

test("综合页按用户和改件意图展示首组，乐模号保留原始输入", async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", r => { if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
  const handle = "@" + state.accounts.bob.handle;
  await page.goto(search(handle));
  await page.waitForFunction(() => "next" in window);
  expect(chunks).toContain(200);
  expect(chunks.every(status => status < 400)).toBe(true);
  const first = page.locator(".lm-search-page__groups > section").first();
  await expect(first).toContainText(state.accounts.bob.name);
  const input = page.locator(".lm-search-page input");
  await expect(input).toHaveValue(handle);
  await input.fill("样机 31 手型");
  await input.press("Enter");
  await expect(first).toContainText("新星改件");
  await expect(first).toContainText("指定型号");
});

test("报价失败可以重试，只有符合预算的型号出现，移除条件恢复原词", async ({ page }) => {
  let down = true;
  let requests = 0;
  await page.route(quoteRoute, async route => {
    requests++;
    if (down) return route.fulfill({ status: 503, json: { message: "报价不可用" } });
    const hour = Math.floor(Date.now() / 3600000);
    const items = ["cnmodel00000001", "cnmodel00000002"].map((kit, i) =>
      ({ kit, hour, jd: 9000 + i, taobao: 0, pinduoduo: 0 }));
    await route.fulfill({ json: { page: 1, perPage: 1000, totalPages: 1, totalItems: items.length, items } });
  });
  await page.goto(search("90元以内"));
  const error = page.locator(".lm-search-page__group-error");
  await expect(error).toContainText("今日报价加载失败");
  down = false;
  await error.getByRole("button", { name: "重试" }).click();
  const hits = page.locator(".lm-search-page__kits a");
  await expect(hits).toHaveCount(1);
  await expect(hits).toHaveAttribute("href", "/kits/cnmodel00000001");
  await expect(hits).toContainText("¥90.00");
  await expect(page.getByText(/暂无报价，未计入结果/)).toBeVisible();
  const count = requests;
  const input = page.locator(".lm-search-page input");
  await input.fill("红莲 89元以内");
  await input.press("Enter");
  await expect(page.getByText("没有符合预算的型号")).toBeVisible();
  await expect(hits).toHaveCount(0);
  expect(requests).toBe(count);
  await page.getByRole("button", { name: "移除条件 89元以内" }).click();
  await expect(input).toHaveValue("红莲");
  await expect(hits.first()).toContainText("红莲");
  await expect(page).toHaveURL(search("红莲"));
});

test("搜索条件四档宽度可撤销，长按滑出取消，减少动效时不缩放", async ({ page }) => {
  const query = "万代元祖二点零水贴 不要初音";
  await page.goto(search(query));
  const chips = page.getByRole("group", { name: "已识别的搜索条件" });
  const remove = chips.getByRole("button", { name: "移除条件 万代" });
  await expect(chips.getByRole("button")).toHaveCount(5);
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    const box = (await remove.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width !== 390) continue;
    const cdp = await page.context().newCDPSession(page);
    const point = { x: box.x + 18, y: box.y + 18 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.waitForTimeout(750);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, y: point.y - 65 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(page.locator(".lm-search-page input")).toHaveValue(query);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await remove.dispatchEvent("pointerdown", { isPrimary: true, pointerType: "touch", pointerId: 1 });
    await expect(remove).toHaveCSS("scale", "1");
    await remove.dispatchEvent("pointercancel", { isPrimary: true, pointerType: "touch", pointerId: 1 });
  }
  await remove.click();
  await expect(page.locator(".lm-search-page input")).toHaveValue("元祖 2.0 水贴 -初音");
  await expect(remove).toHaveCount(0);
});
