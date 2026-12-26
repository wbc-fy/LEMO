import { test, expect } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test("本人导出与申请、管理员受理和反馈隔离", async ({ page }) => {
  const user = state.accounts.alice;
  const admin = state.accounts.tagReviewer;
  const verify = async (password: string) => {
    const dialog = page.getByRole("dialog", { name: "核验本人身份" });
    await dialog.getByLabel("当前账号密码").fill(password);
    await dialog.getByRole("button", { name: "核验并继续" }).click();
    await expect(dialog).toBeHidden();
  };
  await loginAs(page, user);
  await page.goto("/me/privacy/rights");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const submit = button("提交个人信息申请");
  const detail = "核对本人账号资料测试";
  await page.getByLabel("申请说明").fill(detail);
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: width === 360 ? 600 : 820 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await submit.scrollIntoViewIfNeeded();
    const color = () =>
      submit.evaluate((el) => getComputedStyle(el).backgroundColor);
    const initial = await color();
    await submit.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      pointerId: 1,
      clientX: 0,
    });
    await expect(submit).toHaveCSS("scale", "0.98");
    expect(await color()).toBe(initial);
    await submit.dispatchEvent("pointermove", {
      pointerType: "touch",
      isPrimary: true,
      pointerId: 1,
      clientX: 50,
    });
    await expect(submit).not.toHaveAttribute("data-lm-pressed", "");
  }
  await button("查阅本人资料").click();
  await verify(user.password);
  const data = page.getByLabel("本人资料内容");
  await expect(data).toHaveValue(new RegExp(user.handle));
  const pending = page.waitForEvent("download");
  await button("下载本页 JSON").click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^lemo-profile-\d+\.json$/);
  await download.delete();
  await button("清除本页资料").click();
  await expect(data).toHaveCount(0);
  await page.getByLabel("申请说明").fill(detail);
  await submit.click();
  await verify(user.password);
  const item = page.locator("article").filter({ hasText: detail });
  await expect(item).toBeVisible();
  await logout(page);
  await loginAs(page, admin);
  await page.goto("/admin");
  await page.getByRole("button", { name: /举报审核/ }).click();
  await page.getByRole("navigation", { name: "审核队列" }).getByRole("button", { name: "个人信息" }).click();
  await button("待办个人信息申请").click();
  await verify(admin.password);
  await item.getByLabel("给申请人的反馈").fill("已受理账号核对");
  await item.getByLabel("内部处理依据").fill("核验记录仅管理可见");
  await item.getByRole("button", { name: "受理申请" }).click();
  await verify(admin.password);
  await expect(item).toContainText("核验记录仅管理可见");
  await logout(page);
  await loginAs(page, user);
  await page.goto("/me/privacy/rights");
  await button("查看申请进度").click();
  await verify(user.password);
  await expect(item).toContainText("已受理账号核对");
  await expect(item).not.toContainText("核验记录仅管理可见");
});
