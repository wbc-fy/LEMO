import { test, expect } from "../support/fixtures";

for (const width of [360, 390, 960, 1280]) {
  test("注册短信开关、协议和人机验证 " + width, async ({ page, baseURL }) => {
    let enabled = false;
    let sends = 0;
    await page.setViewportSize({ width, height: 800 });
    // 浏览器不接触真实 PB 或供应商，只允许本地页面、静态资源和模拟状态。
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/lemo/sms/status") return route.fulfill({ json: { enabled, bound: false } });
      if (url.pathname === "/api/lemo/sms/send") sends++;
      if (url.origin === new URL(baseURL!).origin && !url.pathname.startsWith("/api/")) return route.fallback();
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto("/login");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    await page.getByRole("tab", { name: "注册" }).click();
    const consent = page.locator(".lm-consent input");
    const phone = page.locator("#sms-phone");
    await expect(phone).toHaveCount(0);
    const status = page.waitForResponse(r => r.url().endsWith("/api/lemo/sms/status"));
    await consent.check();
    await status;
    await expect(phone).toHaveCount(0);
    await consent.uncheck();
    enabled = true;
    await consent.check();
    await phone.fill("13800000000");
    await page.getByRole("button", { name: "获取短信验证码" }).click();
    await expect(page.getByText("请先完成人机验证")).toBeVisible();
    expect(sends).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await consent.uncheck();
    await expect(phone).toHaveCount(0);
    await page.getByRole("tab", { name: "登录" }).click();
    await expect(page.locator("#login-email")).toBeVisible();
    await page.getByText("忘记密码？").click();
    await expect(page.getByText(/目前仅支持通过账号邮箱找回密码/)).toBeVisible();
    await expect(page.locator("#forgot-email")).toBeVisible();
    await expect(page.getByText("获取短信验证码")).toHaveCount(0);
    await expect(page.getByText("发送重置邮件")).toBeVisible();
    await page.getByText("返回登录").click();
    await expect(page.locator("#login-email")).toBeVisible();
    expect(sends).toBe(0);
    await expect(phone).toHaveCount(0);
  });
}
