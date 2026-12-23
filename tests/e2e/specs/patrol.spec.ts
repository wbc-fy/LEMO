import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("值守面板在窄屏与桌面登记巡查，不改变共享实例开关", async ({ page, network }) => {
  const failures: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/_next/static/") && res.status() >= 400) failures.push(res.url());
  });
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/admin");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  await page
    .getByRole("button", { name: /内容巡查/ })
    .first()
    .click();
  const panel = page.getByRole("region", { name: "社区值守" });
  const budget = panel.getByRole("region", { name: "AI 审核用量" });
  await expect(budget.getByText("已关闭")).toBeVisible();
  await expect(budget).toContainText("已审文字 0 次");
  await expect(budget).toContainText("图片 0 张");
  await expect(budget).toContainText("预计费用 0.00 元");
  await expect(budget).toContainText("剩余额度 25.00 元");
  await expect(budget).toContainText("预留 5.00 元");
  await panel.getByText(/正常模式下按北京时间/).click();
  await panel.getByRole("button", { name: "查看待审评论、资料与展柜" }).click();
  await expect(panel.getByText(/按提交时间审核/)).toBeVisible();
  await panel.getByText("管理员巡查台账").click();
  await panel.getByLabel("巡查范围").fill("巡查测试队列");
  await panel.getByLabel("检查条数").fill("2");
  await panel.getByLabel("发现与处置").fill("已核验待审图片");
  const submit = panel.getByRole("button", { name: "登记巡查" });
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(budget).toBeVisible();
    expect(await budget.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await submit.scrollIntoViewIfNeeded();
    const color = () => submit.evaluate((el) => getComputedStyle(el).backgroundColor);
    const before = await color();
    await submit.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      pointerId: 1,
      clientX: 0,
    });
    await expect(submit).toHaveCSS("scale", "0.98");
    expect(await color()).toBe(before);
    await submit.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "touch" });
  }
  await submit.click();
  await expect(panel.getByText("巡查 · 巡查测试队列").first()).toBeVisible();
  await expect(panel.getByLabel("发现与处置")).toHaveValue("");
  expect(network.requests.some((url) => url.endsWith("/api/lemo/patrol"))).toBe(true);
  expect(failures).toEqual([]);
});
