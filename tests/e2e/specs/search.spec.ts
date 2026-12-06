/**
 * 全局搜索（真实 UI + 真实 PB）：/search?q=星尘 命中改件与笔记；
 * tab 切换只保留对应分组（不串组），属于 P2 搜索可靠性的端到端腿。
 */
import { expect, test } from "@playwright/test";
import { state } from "../support/helpers";

test.describe("全局搜索", () => {
  test("关键词命中改件与笔记，tab 过滤不串组", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent("星尘")}`);

    const noteLink = page.getByRole("link", { name: `查看笔记：${state.posts.search.title}` });
    const partLink = page.getByRole("link", { name: `查看改件：${state.parts.search.title}` });

    // 综合 tab：两组都命中
    await expect(noteLink).toBeVisible();
    await expect(partLink).toBeVisible();

    // 笔记 tab：只有笔记
    await page.getByRole("tab", { name: "笔记" }).click();
    await expect(noteLink).toBeVisible();
    await expect(page.getByRole("link", { name: `查看改件：${state.parts.search.title}` })).toHaveCount(0);

    // 改件 tab：只有改件
    await page.getByRole("tab", { name: "改件" }).click();
    await expect(partLink).toBeVisible();
    await expect(page.getByRole("link", { name: `查看笔记：${state.posts.search.title}` })).toHaveCount(0);
  });
});
