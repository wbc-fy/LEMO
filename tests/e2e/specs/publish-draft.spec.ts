import { expect, test } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test("发布草稿写入失败仍能恢复，切号不可见，回原账号只补存一次", async ({ page }) => {
  const title = "草稿断点 " + state.runId;
  const body = "仅由本人恢复的正文";
  const titleField = page.locator("form").getByLabel("标题（必填）");
  const contentField = page.locator("form").getByLabel("正文");
  const save = page.getByRole("button", { name: "存草稿", exact: true });
  let offline = true;
  let rejected = 0;
  let writes = 0;
  await page.route("**/api/collections/posts/records*", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    if (offline) {
      rejected++;
      return route.fulfill({ status: 503, json: { message: "测试草稿暂不可用" } });
    }
    writes++;
    return route.fallback();
  });

  await loginAs(page, state.accounts.alice);
  await page.goto("/publish");
  await titleField.fill(title);
  await contentField.fill(body);
  await save.click();
  await expect.poll(() => rejected).toBeGreaterThan(0);
  await expect(page.getByText("文字已暂存本机", { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(titleField).toHaveValue(title);
  await expect(contentField).toHaveValue(body);

  await logout(page);
  await loginAs(page, state.accounts.bob);
  await page.goto("/publish");
  await expect(titleField).toHaveValue("");
  await expect(contentField).toHaveValue("");
  await expect(save).toBeDisabled();

  await logout(page);
  await loginAs(page, state.accounts.alice);
  await page.goto("/publish");
  await expect(titleField).toHaveValue(title);
  await expect(contentField).toHaveValue(body);
  offline = false;
  await save.click();
  await expect(page.getByText("文字已存草稿箱", { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/publish\?edit=/);
  await expect(titleField).toHaveValue(title);
  await expect(contentField).toHaveValue(body);
  expect(writes).toBe(1);
});
