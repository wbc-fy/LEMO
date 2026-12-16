import { expect, type Page } from "@playwright/test";

/** 通过当前分区的可访问入口展开，等动画结束再量布局或操作筛选。 */
export async function showPartTools(page: Page) {
  const tools = page.locator("#part-tools");
  await expect(tools).toBeAttached();
  await expect(async () => {
    if (await tools.getAttribute("data-open") === "false") {
      await page.locator('button[aria-controls="part-tools"]').click({ timeout: 1500 });
    }
    await expect(tools).toHaveAttribute("data-open", "true", {timeout: 1000});
    await expect.poll(() => tools.evaluate(el => el.clientHeight), {timeout: 1000}).toBeGreaterThanOrEqual(44);
  }).toPass({timeout: 8000});
}

export async function openPartFilters(page: Page) {
  await showPartTools(page);
  await page.locator(".lm-discovery__filter-open").click();
  const sheet = page.locator(".lm-filter-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

export async function applyPartFilters(page: Page, ...labels: string[]) {
  const sheet = await openPartFilters(page);
  for (const name of labels) await sheet.getByRole("button", { name, exact: true }).click();
  await sheet.getByRole("button", { name: "确认", exact: true }).click();
  await expect(sheet).toHaveCount(0);
}
