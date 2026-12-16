import { test, expect } from "../support/fixtures";

test("隐私菜单短划不触发点击，长划复用返回入口", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/me");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  await page.getByRole("link", { name: /隐私与账号/ }).click();
  const row = page.getByRole("button", { name: /用户协议/ });
  await expect(row).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  async function swipe(distance: number) {
    const rect = (await row.boundingBox())!;
    const y = Math.round(rect.y + rect.height / 2);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 30, y }] });
    for (let i = 1; i <= 5; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 30 + i * distance / 5, y }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await swipe(45);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/me\/privacy$/);
  await swipe(155);
  await expect(page).toHaveURL(/\/me$/);
});
