import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("专项核查由本人确认，窄屏及桌面可用", async ({ page }) => {
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/admin");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  await page
    .getByRole("button", { name: /内容巡查/ })
    .first()
    .click();
  await page.getByRole("button", { name: /存量账号/ }).click();
  const panel = page.getByRole("region", { name: "专项核查" });
  await expect(panel.getByText(/符合条件/)).toBeVisible();
  await expect(panel.getByText("账号与公开帖子分布")).toBeVisible();
  const card = panel
    .locator("article")
    .filter({ hasText: /按普通用户保护|依据不足/ })
    .first();
  await card.getByRole("button", { name: "逐条核查" }).click();
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    await expect.poll(() => panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
  }
  await panel.getByRole("button", { name: /核查结论/ }).click();
  await page.getByRole("menuitemradio", { name: "普通账号" }).click();
  await panel.getByLabel("核查依据").fill("隔离环境模拟核对");
  await panel.getByLabel("专项核验密码").fill(state.accounts.tagReviewer.password);
  const save = panel.getByRole("button", { name: "确认追加登记" });
  await expect(save).toBeDisabled();
  await panel.getByLabel(/我已本人/).check();
  await save.click();
  await expect(panel.getByText("已追加登记")).toBeVisible();
  await expect(panel.getByText(/隔离环境模拟核对/)).toBeVisible();
});
