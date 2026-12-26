import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("后台自动化中心只在确认后提交，缺失指标和窄屏均可用", async ({ page }) => {
  const broken: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url());
  });
  await loginAs(page, state.accounts.tagReviewer);
  let writes = 0;
  await page.route("**/api/admin/automation", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ key: "catalog", action: "pause" });
      writes++;
      return route.fulfill({ status: 202, json: { result: "accepted" } });
    }
    return route.fulfill({
      json: {
        at: 1750000000,
        waiting: 40,
        errors: 1,
        cpu: 20,
        memory: 62,
        disk: 65,
        tasks: [
          {
            key: "catalog",
            rounds: { full: { completed: 0, failed: 24 }, light: { completed: 21, failed: 0 } },
            state: writes ? "paused" : "scheduled",
            events: [{ at: 1750000000, result: "deferred" }],
          },
          { key: "images", state: "scheduled", events: [] },
        ],
      },
    });
  });
  await page.goto("/admin");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const open = page.getByRole("button", { name: /自动化管理中心/ });
  await open.click();
  await expect(page.getByText("需要关注")).toBeVisible();
  await expect(page.getByText("深采 · 0/24（0%）")).toBeVisible();
  await expect(page.getByText("轻采 · 21/21（100%）")).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await page.setViewportSize({ width: 390, height: 810 });
  const refresh = page.getByRole("button", { name: "刷新", exact: true });
  await refresh.scrollIntoViewIfNeeded();
  const point = await refresh.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const bg = () => refresh.evaluate((el) => getComputedStyle(el).backgroundColor);
  const before = await bg();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await page.waitForTimeout(500);
  expect(await bg()).toBe(before);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ ...point, x: point.x - 120 }],
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(refresh).not.toHaveAttribute("data-lm-pressed", "");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(refresh).toBeEnabled();
  await cdp.detach();
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "执行一次" }).click();
    await page.getByRole("button", { name: "取消", exact: true }).click();
  }
  expect(writes).toBe(0);
  await page.locator("summary").filter({ hasText: "运行记录 · 1" }).click();
  await expect(page.getByText(/暂缓执行/)).toBeVisible();
  await page.getByRole("button", { name: "暂停调度" }).click();
  await page.getByRole("button", { name: "确认暂停调度" }).click();
  await expect(page.getByRole("button", { name: "恢复调度" })).toBeVisible();
  await page.getByRole("button", { name: "返回台账" }).click();
  await open.click();
  await expect(page.getByRole("button", { name: "恢复调度" })).toBeVisible();
  expect(writes).toBe(1);
  expect(broken).toEqual([]);
});
