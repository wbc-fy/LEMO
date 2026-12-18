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

/** 仅旧版返回快照仍可带关键词。使用过期预览投影，让页面从服务端重新取列表。 */
export async function restorePartKeyword(page: Page) {
  await page.addInitScript(() => {
    if (location.pathname !== "/mod-parts" || sessionStorage.getItem("restoredPartKeyword")) return;
    sessionStorage.setItem("restoredPartKeyword", "1");
    sessionStorage.setItem("lemo.modparts.discovery.v3", JSON.stringify({
      kind: "all", sort: "comprehensive", categories: [], keyword: "E2E",
      items: [{ id: "old", title: "旧缓存", effectPhotos: [], glbKey: "old/ticket-e2e/model.glb" }],
      total: 1, page: 1, scroll: 0,
    }));
  });
}
