import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

test("个人主页展示公开统计和照片代表作，切换笔记与喜欢后仍可阅读", async ({ page }) => {
  const chunks: number[] = [];
  page.on("response", response => {
    if (response.url().includes("/_next/static/chunks/")) chunks.push(response.status());
  });
  await page.goto("/u/" + state.accounts.alice.handle);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.every(status => status === 200 || status === 304)).toBe(true);
  const header = page.getByRole("region", { name: "主页资料" });
  // 切换断点时旧布局可能仍在 DOM 中，只核对当前可见且可访问的代表作链接。
  const feature = page.getByRole("link", { name: /^高赞笔记/ }).filter({ visible: true });
  const notes = page.getByRole("tab", { name: /^笔记 \d+/ });
  const likes = page.getByRole("tab", { name: /^喜欢 \d+/ });
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 600 });
    await expect(header).toBeVisible();
    await expect(feature).toHaveCount(1);
    await expect(feature).toContainText(state.posts.search.title);
    await expect(feature).toHaveAttribute("href", "/posts/" + state.posts.search.legacyId);
    await notes.click();
    await expect(page.getByRole("link", { name: "查看笔记：" + state.posts.alice.title })).toBeVisible();
    await likes.click();
    await expect(likes).toHaveAttribute("aria-selected", "true");
    await notes.click();
    await expect(notes).toHaveAttribute("aria-selected", "true");
    expect(await header.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});
