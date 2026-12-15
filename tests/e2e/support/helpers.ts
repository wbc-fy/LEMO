/** 规格共用动作：真实 UI 登录/登出（不注入 localStorage token，避免跳过登录页状态机）。 */
import { expect, type Page } from "@playwright/test";
import { state, type E2EAccount } from "./state";

export async function loginAs(page: Page, account: E2EAccount | { handle: string; password: string }) {
  await page.goto("/login");
  const form = page.locator("form.lm-auth__form");
  await form.getByLabel("用户名 / 邮箱").fill(account.handle);
  await form.getByLabel("密码", { exact: true }).fill(account.password);
  await form.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/me$/, { timeout: 20_000 });
  await expect(page.getByText(`LEMO号：${account.handle}`)).toBeVisible();
}

export async function logout(page: Page) {
  await page.goto("/me");
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.getByRole("dialog").getByRole("button", {name:"确认退出"}).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem("lemo.pb.auth"))).toBeNull();
}

/** 等两帧，用于"响应已交付、React 已提交"之后再断言没有旧结果闪回。 */
export async function settleFrames(page: Page, frames = 3) {
  await page.evaluate((count) => new Promise<void>((resolve) => {
    let left = count;
    const tick = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), frames);
}

export { state };
