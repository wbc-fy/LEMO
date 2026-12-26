import { test, expect } from "../support/fixtures";
import { state } from "../support/helpers";

test("公开主页仅显示可信 IP 归属地并标明来源，缺省隐藏", async ({ page }) => {
  await page.goto("/u/" + state.accounts.raceOld.handle);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  // 水合切换期间可能同时保留隐藏的服务端节点，只核对实际可访问的主页资料。
  const profile = page.getByRole("region", { name: "主页资料" });
  await expect(profile).toHaveCount(1);
  await expect(profile).toContainText("IP 归属地 北京");
  const link = profile.getByRole("link", { name: "IP Geolocation by DB-IP" });
  await expect(link).toHaveAttribute("href", "https://db-ip.com/");
  await expect(link).toHaveAttribute("referrerpolicy", "no-referrer");
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(link).toBeVisible();
    expect(await profile.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.goto("/u/" + state.accounts.raceNew.handle);
  await expect(profile).toBeVisible();
  await expect(profile).not.toContainText("IP 归属地");
});
