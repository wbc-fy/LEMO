import { expect, type Page } from "@playwright/test";

export async function openPartFilters(page: Page) {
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
