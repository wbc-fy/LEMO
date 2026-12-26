import { expect, test } from "../support/fixtures";
import { pbRouteMatcher } from "../support/pb-route";

test("跨页搜索先展示较早的同名改件，追加后不重不漏", async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", r => { if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
  await page.goto("/search?tab=parts&q=" + encodeURIComponent("分页作品 01"));
  await page.waitForFunction(() => "next" in window && Object.keys(document.querySelector("input") ?? {}).some(k => k.startsWith("__react")));
  expect(chunks).toContain(200);
  expect(chunks.every(status => status < 400)).toBe(true);
  const parts = page.locator('.lm-search-page a[href^="/mod-parts/"]');
  await expect(parts).toHaveCount(24);
  await expect(parts.first()).toContainText("分页作品 01");
  // 持续到手动重试前，覆盖底层请求的自动重试。
  let rejectSecondPage = true;
  await page.route(pbRouteMatcher("/api/collections/mod_parts/records"), async route => {
    if (rejectSecondPage && new URL(route.request().url()).searchParams.get("page") === "2") {
      return route.fulfill({ status: 503, json: { message: "翻页失败" } });
    }
    await route.fallback();
  });
  await page.getByRole("button", { name: "加载更多（24/25）" }).click();
  const retry = page.getByRole("button", { name: "重试" });
  await expect(retry).toBeVisible();
  await expect(parts).toHaveCount(24);
  rejectSecondPage = false;
  await retry.click();
  await expect(parts).toHaveCount(25);
  expect(new Set(await parts.evaluateAll(nodes => nodes.map(n => n.getAttribute("href")))).size).toBe(25);
});

test("适配型号查询与关联改件查询失败时分别重试", async ({ page }) => {
  let indexDown = true;
  let kitsDown = true;
  await page.route("/api/search/kits", async route => {
    if (indexDown && route.request().postDataJSON()?.keyword === "样机 31") {
      return route.fulfill({ status: 503, json: { message: "索引不可用" } });
    }
    await route.fallback();
  });
  await page.route(pbRouteMatcher("/api/collections/kits/records"), async route => {
    if (kitsDown) return route.fulfill({ status: 503, json: { message: "档案不可用" } });
    await route.fallback();
  });
  await page.goto("/search?tab=parts&q=" + encodeURIComponent("样机 31 手型"));
  const retryKit = page.getByRole("button", { name: "重试适配型号" });
  await expect(retryKit).toBeVisible();
  indexDown = false;
  await retryKit.click();
  await expect(page.getByRole("button", { name: /样机 31/ })).toHaveAttribute("aria-pressed", "true");
  const groupError = page.locator(".lm-search-page__group-error");
  await expect(groupError).toContainText("改件加载失败");
  kitsDown = false;
  await groupError.getByRole("button", { name: "重试" }).click();
  await expect(page.getByRole("link", { name: /查看改件：新星改件/ })).toContainText("指定型号");
  await expect(groupError).toHaveCount(0);
});

for (const width of [360, 390, 960, 1280]) {
  test("型号适配与原词搜索相互独立，切换版本不保留旧改件 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/search?q=" + encodeURIComponent("样机 31 手型"));
    const target = page.getByRole("group", { name: "按型号找改件" });
    const part = page.getByRole("link", { name: /查看改件：新星改件/ });
    await expect(part.locator(".lm-kit-spec")).toHaveText("指定型号");
    await expect(part.locator(".lm-note__type")).toHaveText("图文展示");
    const original = target.getByRole("button", { name: "按原词搜索" });
    if (width === 390) {
      const cdp = await page.context().newCDPSession(page);
      const box = (await original.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      const position = { x: box.x + 18, y: box.y + 18 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [position] });
      await page.waitForTimeout(750); // 超过系统长按阈值后滑出取消
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...position, y: position.y - 65 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await expect(part).toContainText("指定型号");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await original.dispatchEvent("pointerdown", { isPrimary: true, pointerType: "touch", pointerId: 1 });
      await expect(original).toHaveCSS("scale", "1");
      await original.dispatchEvent("pointercancel", { isPrimary: true, pointerType: "touch", pointerId: 1 });
    }
    await original.click();
    await expect(part).toHaveCount(0);
    await target.getByRole("button", { name: /样机 31/ }).click();
    await expect(part).toContainText("指定型号");
    const input = page.locator(".lm-search-page input");
    await input.fill("样机 3 手型");
    await input.press("Enter");
    await expect(target.getByRole("button", { name: "按原词搜索" })).toHaveAttribute("aria-pressed", "true");
    await expect(part).toHaveCount(0);
    const expand = target.getByRole("button", { name: "更多型号" });
    if (await expand.isVisible()) await expand.click();
    await target.getByRole("button", { name: /样机 31/ }).click();
    await expect(part).toContainText("指定型号");
    const tab = page.getByRole("tab", { name: "改件", exact: true });
    const top = (await tab.boundingBox())!.y;
    await tab.click();
    await expect(part).toBeVisible();
    expect(Math.abs((await tab.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
    await target.getByRole("button", { name: /样机 30/ }).click();
    await expect(part).toHaveCount(0);
    await expect(page.getByText(/没有找到.*相关的改件/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("tab", { name: "综合", exact: true }).click();
    await expect(target.getByRole("button", { name: /样机 30/ })).toHaveAttribute("aria-pressed", "true");
    expect(Math.abs((await tab.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
  });
}
