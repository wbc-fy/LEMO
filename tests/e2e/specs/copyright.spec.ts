import { test, expect } from "../support/fixtures";
import { state, loginAs } from "../support/helpers";

test("游客从图文改件提交通知，凭码查询，后台查看证据", async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status());
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/mod-parts/" + state.parts.photoMulti.id);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(chunks).toContain(200);
  await page.getByRole("link", { name: "版权投诉", exact: true }).click();
  await expect(page.getByLabel("作品编号")).toHaveValue(state.parts.photoMulti.id);
  await page.getByLabel(/权利人或代理人/).fill("测试权利人");
  await page.getByLabel("联系邮箱或电话").fill("test@example.invalid");
  await page.getByLabel(/原作名称/).fill("原作和争议位置说明");
  await page.getByLabel(/权属或代理依据/).fill("样例创作记录及授权依据");
  await page.getByRole("checkbox", { name: /我保证身份/ }).check();
  await page.getByRole("button", { name: "提交通知" }).click();
  await expect(page.getByLabel("私人回执码")).toHaveValue(/^[a-zA-Z0-9]{40}$/);
  await page.getByRole("button", { name: "查处理结果" }).click();
  await expect(page.getByText(/待核验 · 改件/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/copyright?admin=1");
  await page.getByRole("button", { name: "刷新版权处置队列" }).click();
  await expect(page.getByText("样例创作记录及授权依据")).toBeVisible();
});

test("版权受理页触屏按住、移出、短点与减少动效", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/copyright?kind=mod_parts&target=" + state.parts.photoMulti.id);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const trigger = page.getByRole("button", { name: /^作品类型，/ });
  await expect(trigger).toBeVisible();
  await trigger.scrollIntoViewIfNeeded();
  const box = (await trigger.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: (typeof point)[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [point]);
  await expect(trigger).toHaveAttribute("data-lm-pressed", "");
  await page.waitForTimeout(520);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await touch("touchMove", [{ ...point, x: point.x + 90 }]);
  await touch("touchEnd", []);
  await expect(trigger).not.toHaveAttribute("data-lm-pressed", "");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await touch("touchStart", [point]);
  await expect(trigger).toHaveCSS("scale", "1");
  await touch("touchEnd", []);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
});
