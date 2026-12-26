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
  const billing = budget.getByText(/按北京时间每月重置/);
  await expect(billing).toBeHidden();
  await budget.getByText("计费规则").click();
  await expect(billing).toBeVisible();
  await panel.getByText("调整值守模式与夜审时间").click();
  await panel.getByText(/正常模式下按北京时间/).click();
  await panel.getByRole("button", { name: "查看待审评论、资料与展柜" }).click();
  await expect(panel.getByText(/按提交时间审核/)).toBeVisible();
  await panel.locator("summary").filter({ hasText: "巡查与应急登记" }).click();
  await panel.getByLabel("巡查范围").fill("巡查测试队列");
  await panel.getByLabel("检查条数").fill("2");
  await panel.getByLabel("发现与处置").fill("已核验待审图片");
  const submit = panel.getByRole("button", { name: "登记巡查" });
  await expect(submit).toBeDisabled();
  await panel.getByRole("button", { name: /巡查结论/ }).click();
  await page.getByRole("menuitemradio", { name: "本次未发现违规" }).click();
  await expect(submit).toBeDisabled();
  await panel.getByLabel("我已亲自巡查并确认以上结论").check();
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
  await expect(panel.getByText(/今日已确认巡查/)).toBeVisible();
  await panel.getByText("管理员巡查台账").click();
  await expect(panel.getByText("巡查 · 巡查测试队列").first()).toBeVisible();
  await expect(panel.getByLabel("发现与处置")).toHaveValue("");
  await panel.getByRole("button", { name: /登记类型/ }).click();
  await page.getByRole("menuitemradio", { name: "应急事件" }).click();
  await panel.getByLabel("事件范围").fill("测试风险范围");
  await panel.getByRole("button", { name: /风险分类/ }).click();
  await page.getByRole("menuitemradio", { name: /网络欺凌/ }).click();
  await panel.getByLabel("发现与处置").fill("已限制传播，等待复查");
  await panel.getByLabel("我已核实真实事件").check();
  await panel.getByRole("button", { name: "登记应急事件" }).click();
  await panel.locator("summary").filter({ hasText: "测试风险范围" }).click();
  await panel.getByLabel("办理结果").fill("复核完成");
  await panel.getByLabel("本人确认已完成跟进").check();
  await panel.getByRole("button", { name: "登记办结" }).click();
  await expect(panel.locator("summary").filter({ hasText: "测试风险范围" })).toHaveCount(0);
  await panel.getByText("导出履职记录").click();
  const date = panel.getByLabel("履职日期");
  const today = await date.inputValue();
  await date.fill("2026-02-30");
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await date.fill(today);
  await panel.getByLabel("导出核验密码").fill(state.accounts.tagReviewer.password);
  const pending = page.waitForEvent("download");
  await panel.getByRole("button", { name: "核验并下载 JSON" }).click();
  const file = await pending;
  const fs = await import("node:fs/promises");
  const data = JSON.parse(await fs.readFile(await file.path(), "utf8"));
  await file.delete();
  expect(data.items.map((r: { action: string }) => r.action)).toEqual(
    expect.arrayContaining(["inspect", "incident", "resolveDuty"]),
  );
  expect(network.requests.some((url) => url.endsWith("/api/lemo/patrol"))).toBe(true);
  expect(failures).toEqual([]);
});
