import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

test("无改件用户可从旧链接找到，点昵称进入个人主页", async ({ page }) => {
  const { bob } = state.accounts;
  await page.goto("/search?tab=designers&q=" + encodeURIComponent(bob.handle));
  await expect(page.getByRole("tab", { name: "用户", exact: true })).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("article", { name: bob.name, exact: true });
  await expect(card).toContainText("暂无公开作品");
  await expect(card.locator(".lm-search-page__strip")).toHaveCount(0);
  await card.locator(".lm-search-page__designer-name").click();
  await expect(page).toHaveURL(new RegExp("/u/" + bob.handle + "$"));
});

test("用户卡片展示公开代表作，窄屏和桌面均无横向溢出", async ({ page }) => {
  const { alice } = state.accounts;
  await page.goto("/search?tab=users&q=" + encodeURIComponent(alice.name));
  const card = page.getByRole("article", { name: alice.name, exact: true });
  const work = card.getByRole("link", { name: "查看改件：" + state.parts.search.title });
  await expect(work).toHaveAttribute("href", "/mod-parts/" + state.parts.search.id);
  for (const [width, height] of [[360, 640], [390, 844], [960, 540], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await expect(work).toBeVisible();
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await work.click();
  await expect(page).toHaveURL(new RegExp("/mod-parts/" + state.parts.search.id + "$"));
});
