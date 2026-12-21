import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("未绑定可收藏，喜欢前提示，绑定后主动重试", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  let bound = false;
  let sends = 0;
  await page.route("**/api/lemo/sms/status*", route => route.fulfill({ json: { enabled: true, bound } }));
  await page.route("**/api/lemo/sms/send*", route => { sends++; return route.abort(); });
  await page.goto("/posts/" + state.posts.search.legacyId);
  const like = page.locator(".lm-qreply__like:visible").first();
  const fav = page.locator(".lm-favorite-toggle:visible").first();
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await like.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "请先绑定手机号" });
  await expect(dialog.getByPlaceholder("11 位手机号")).toBeVisible();
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("button", { name: "关闭", exact: true }).last().click();
  await expect(dialog).toBeHidden();
  await fav.click();
  await expect(fav).toHaveAttribute("aria-pressed", "true");
  bound = true;
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  expect(sends).toBe(0);
});
