import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("首次确认成年只需点一次，刷新后不再提示，监护操作单独验密", async ({ page }) => {
  const user = state.accounts.bob;
  await loginAs(page, user);
  await page.goto("/me/privacy");
  const row = page.getByRole("button", { name: /年龄声明/ });
  const dialog = page.getByRole("dialog");
  await row.click();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/me\/privacy$/);
  const adult = page.getByRole("button", { name: "我已满 18 周岁" });
  const password = page.locator('input[type="password"]');
  await expect(adult).toBeVisible();
  await expect(password).toHaveCount(0);
  for (const width of [1280, 960, 390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(adult).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "未满 18 周岁", exact: true }).click();
  await expect(adult).toHaveCount(0);
  await expect(password).toBeVisible();
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await expect(password).toHaveCount(0);
  const requests: unknown[] = [];
  await page.route("**/api/lemo/youth", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.postDataJSON().action === "declare") {
      requests.push(req.postDataJSON());
    }
    await route.continue();
  });
  await adult.click();
  await expect(dialog).toHaveCount(0);
  const status = row.getByText("已满 18 周岁");
  await expect(status).toBeVisible();
  expect(requests).toEqual([{ accountId: user.id, action: "declare", band: "adult" }]);
  await expect(password).toHaveCount(0);
  await page.reload();
  await expect(status).toBeVisible();
  await expect(adult).toHaveCount(0);
  await expect(password).toHaveCount(0);
  await row.click();
  await expect(dialog.getByText("已满 18 周岁")).toBeVisible();
  await expect(password).toHaveCount(0);
  await expect(dialog.getByText(/监护|配对/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "更正年龄段" }).click();
  await expect(password).toBeVisible();
  await password.fill("private");
  await page.goBack();
  await expect(dialog.getByRole("button", { name: "更正年龄段" })).toBeVisible();
  await expect(password).toHaveCount(0);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/me\/privacy$/);
  await page.goto("/me/privacy/youth");
  await expect(dialog.getByText("已满 18 周岁")).toBeVisible();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeVisible();
  await page.goto("/help");
  await page.getByRole("button", { name: "家庭管理" }).click();
  await expect(password).toBeVisible();
  await expect(dialog.getByRole("button", { name: "查看和调整我的授权" })).toBeVisible();
});

test("公开互动提示可直接确认成年，提交失败仍能重试", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  let attempts = 0;
  await page.route("**/api/lemo/youth", async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    const { action } = req.postDataJSON();
    if (action === "status") {
      const response = await route.fetch();
      const view = await response.json();
      return route.fulfill({ response, json: { ...view, required: !view.band } });
    }
    if (action === "declare" && ++attempts === 1) return route.fulfill({ status: 503, json: {} });
    await route.continue();
  });
  await page.goto("/me");
  const adult = page.getByRole("button", { name: "我已满 18 周岁" });
  await expect(page.getByText("公开互动前，请确认年龄")).toBeVisible();
  await adult.click();
  await expect(page.getByText("确认失败，请重试")).toBeVisible();
  await adult.click();
  await expect(adult).toHaveCount(0);
  await expect(page).toHaveURL(/\/me$/);
  expect(attempts).toBe(2);
});

test("儿童注册拦截、未成年人模式与求助", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("tab", { name: "注册" }).click();
  const age = page.getByRole("button", { name: /^未满 18 周岁/ });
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
  await expect(page.getByRole("heading", { name: "模型小课堂" })).toBeVisible();
  await expect(page.getByText(/配对码|监护授权|等待人工核验/)).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  const guide = page.getByRole("button", { name: /给机甲选三种颜色/ });
  await expect(guide).toBeVisible();
  if (await guide.isEnabled()) {
    await guide.click();
    await expect(page.getByRole("dialog")).toContainText("六格画主色");
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } else await expect(page.getByText("夜间休息中")).toBeVisible();
  await page.goto("/");
  await expect(guide).toBeVisible();
  await expect(page.locator(".lm-plaza-layout, .lm-bottomnav")).toHaveCount(0);
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("link", { name: /帮助中心与举报申诉/ }).click();
  await expect(page.locator("#safety")).toBeVisible();
  await page.getByRole("button", { name: "家庭管理" }).click();
  const invite = page.getByRole("button", { name: "生成一次性配对码" });
  await expect(invite).toBeVisible();
  await page.getByLabel("每次操作请重新输入本人密码").fill(state.newUser.password);
  await invite.click();
  await expect(page.getByText(/仅向监护人当面出示/)).toBeVisible();
  await expect(page.getByLabel("每次操作请重新输入本人密码")).toHaveValue("");
});
