/**
 * A/B 账号切换（真实 UI）：
 * 同一浏览器上下文里 A 登录 → 自己的「我的笔记」→ 退出 → B 登录 →
 * 只看到 B 的内容，A 的标题不得残留。
 */
import { expect, test } from "@playwright/test";
import { loginAs, logout, state } from "../support/helpers";

test.describe("A/B 账号切换", () => {
  test("切换后列表与身份只属于当前账号", async ({ page }) => {
    await loginAs(page, state.accounts.alice);
    await page.goto("/me/posts");
    await expect(page.getByText(state.posts.alice.title)).toBeVisible();
    await expect(page.getByText(state.posts.bob.title)).toHaveCount(0);

    await logout(page);
    await loginAs(page, state.accounts.bob);
    await page.goto("/me/posts");
    await expect(page.getByText(state.posts.bob.title)).toBeVisible();
    await expect(page.getByText(state.posts.alice.title)).toHaveCount(0);
  });
});
