import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

test("儿童注册拦截、未成年人模式与求助", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("tab", { name: "注册" }).click();
  const age = page.getByRole("button", { name: /^年龄段/ });
  await age.click();
  await page.getByRole("menuitemradio", { name: "未满 14 周岁" }).click();
  await expect(page.locator("#reg-handle")).toHaveCount(0);
  await expect(page.locator("#sms-phone")).toHaveCount(0);
  await age.click();
  await page.getByRole("menuitemradio", { name: "16–17 周岁" }).click();
  const form = page.locator("form.lm-auth__form");
  await form.getByLabel("用户名（LEMO号）").fill("young" + Date.now());
  await form.getByLabel("密码", { exact: true }).fill(state.newUser.password);
  await form.getByLabel("确认密码").fill(state.newUser.password);
  await form.getByRole("checkbox", { name: "我已阅读并同意" }).check();
  await form.getByRole("button", { name: "注册", exact: true }).click();
  await expect(page).toHaveURL(/\/me$/, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "未成年人保护中心" })).toBeVisible();
  await page.goto("/");
  const invite = page.getByRole("button", { name: "生成一次性配对码" });
  await expect(invite).toBeVisible();
  await page.getByLabel("每次操作请重新输入本人密码").fill(state.newUser.password);
  await invite.click();
  await expect(page.getByText(/仅向监护人当面出示/)).toBeVisible();
  await expect(page.getByLabel("每次操作请重新输入本人密码")).toHaveValue("");
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("link", { name: /网络欺凌举报/ }).click();
  await expect(page.locator("#safety")).toBeVisible();
});
