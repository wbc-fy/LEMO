import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("未登录举报、管理员答复、原回执复核", async ({ page, network }) => {
  await page.goto("/help#safety");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const section = page.locator("#safety");
  const submit = section.getByRole("button", { name: "提交给管理员" });
  const detail = "核查测试站内编号 E2E-123 的广告内容";
  await section.getByLabel("问题说明").fill(detail);
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: width === 360 ? 600 : 820 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await submit.scrollIntoViewIfNeeded();
    const color = () => submit.evaluate((el) => getComputedStyle(el).backgroundColor);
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
  await submit.click();
  const code = section.locator("#ticket");
  await expect(code).toHaveValue(/^[A-Za-z0-9]{32}$/);
  const ticket = await code.inputValue();
  await loginAs(page, state.accounts.tagReviewer);
  await page.goto("/admin");
  await page.getByRole("button", { name: /举报审核/ }).click();
  await page.getByRole("navigation", { name: "审核队列" }).getByRole("button", { name: "工单" }).click();
  await page.getByRole("button", { name: "查看待处理投诉与申诉" }).click();
  const item = page.locator("article").filter({ hasText: detail });
  await item.getByRole("button", { name: /处理方式/ }).click();
  await page.getByRole("menuitemradio", { name: "未认定违规" }).click();
  await item.getByLabel("内部核查依据").fill("内部证据编号");
  await item.getByLabel("处理结果").fill("未发现违规广告");
  await item.getByRole("button", { name: "回复并结案" }).click();
  await expect(item).toHaveCount(0);
  await page.goto("/help#safety");
  await code.fill(ticket);
  await section.getByRole("button", { name: "查询处理结果" }).click();
  await expect(section).toContainText("未发现违规广告");
  await expect(section).not.toContainText("内部证据编号");
  await section.getByLabel("复核理由").fill("补充证据请再次核实");
  await section.getByRole("button", { name: /申请复核/ }).click();
  await expect(section).toContainText("已申请复核");
  expect(network.requests.some((url) => url.includes(ticket))).toBe(false);
});
