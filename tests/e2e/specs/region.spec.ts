import { test, expect } from "../support/fixtures";
import { state } from "../support/helpers";

test("公开主页仅显示可信 IP 归属地并标明来源，缺省隐藏", async ({ page }) => {
  await page.goto("/u/" + state.accounts.raceOld.handle);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  await expect(page.locator(".lm-cover-head")).toContainText("IP 归属地 北京");
  const link = page.getByRole("link", { name: "IP Geolocation by DB-IP" });
  await expect(link).toHaveAttribute("href", "https://db-ip.com/");
  await expect(link).toHaveAttribute("referrerpolicy", "no-referrer");
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(link).toBeVisible();
    expect(await page.locator(".lm-cover-head").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.goto("/u/" + state.accounts.raceNew.handle);
  await expect(page.locator(".lm-cover-head")).toBeVisible();
  await expect(page.locator(".lm-cover-head")).not.toContainText("IP 归属地");
});
