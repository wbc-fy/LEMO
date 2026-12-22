import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("投稿菜单快速返回只关闭菜单并复原焦点", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 820});
  await loginAs(page, state.accounts.alice);
  await page.goto("/me/parts");
  const menu = page.locator(".lm-own-parts__more").first();
  await menu.locator("summary").click();
  await expect(menu).toHaveAttribute("open", "");
  await page.goBack();
  await expect(menu.locator("summary")).toBeFocused();
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(page).toHaveURL(/\/me\/parts$/);
});

test("核对入柜按两种返回均保留两款，未实际入柜", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 820});
  await loginAs(page, state.accounts.alice);
  await page.goto("/cabinet#add");
  await page.getByRole("button", { name: /更多属性/ }).click();
  await page.getByText("资料库与批量入柜", {exact:true}).click();
  const sheet = page.locator(".lm-sheet").last();
  const tiles = sheet.locator("button[aria-pressed]:not(:disabled)");
  await tiles.nth(0).click();
  await tiles.nth(1).click();
  for (const system of [true, false]) {
    await sheet.getByText("核对清单", {exact:true}).click();
    await expect(sheet.getByText("确认入柜", {exact:true})).toBeVisible();
    if (system) await page.goBack();
    else await sheet.getByText("返回", {exact:true}).click();
    await expect(sheet.getByText("核对清单", {exact:true})).toBeVisible();
    await expect(sheet).toContainText("已选 2 款");
    await expect(sheet.locator('button[aria-pressed="true"]')).toHaveCount(2);
  }
});
