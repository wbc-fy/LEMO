import { test, expect } from "../support/fixtures";

for (const width of [360, 390, 960, 1280]) {
  test("注册短信开关、协议与验证码 " + width, async ({ page, baseURL }) => {
    let enabled = false;
    let sends = 0;
    await page.setViewportSize({ width, height: 800 });
    // 浏览器不接触真实 PB 或供应商，只允许本地页面、静态资源和模拟状态。
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/lemo/sms/status") return route.fulfill({ json: { enabled, bound: false } });
      if (url.pathname.startsWith("/api/lemo/sms/") && route.request().method() === "POST") {
        sends++;
        if (url.pathname.endsWith("/phone-send"))
          return route.fulfill({ json: { ok: true, signName: "本地测试" } });
        return route.fulfill({ status: 400, json: { message: "短信验证码错误" } });
      }
      if (url.origin === new URL(baseURL!).origin && !url.pathname.startsWith("/api/")) return route.fallback();
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto("/login");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    await page.getByRole("tab", { name: "注册" }).click();
    const consent = page.locator(".lm-consent input");
    const phone = page.locator("#sms-phone");
    await expect(consent).not.toBeChecked();
    await expect(phone).toHaveCount(0);
    enabled = true;
    await page.reload();
    await expect(page.getByRole("tab", { name: "手机登录" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('input[type="password"], #reg-handle, #reg-email, #reg-name')).toHaveCount(0);
    await expect(page.getByText("我已满 18 周岁")).toHaveCount(0);
    await expect(page.locator(".lm-consent .lm-policy-link")).toHaveCount(2);
    await phone.fill("13800000000");
    const send = page.getByRole("button", { name: "获取验证码" });
    await send.click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("请先阅读并同意隐私政策与用户协议");
    expect(sends).toBe(0);
    await consent.check();
    await send.click();
    await expect(page.getByText("已发送，请查收【本地测试】短信")).toBeVisible();
    await page.locator("#sms-code").fill("000000");
    await page.getByRole("button", { name: "登录 / 注册" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("短信验证码错误");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await consent.uncheck();
    await expect(page.locator("#sms-code")).toHaveValue("");
    await page.getByRole("tab", { name: "密码登录" }).click();
    await expect(page.locator("#login-email")).toBeVisible();
    enabled = false;
    const disabled = page.waitForResponse(r => r.url().endsWith("/api/lemo/sms/status"));
    await page.getByText("忘记密码？").click();
    await disabled;
    await expect(page.getByText(/目前仅支持通过账号邮箱找回密码/)).toBeVisible();
    await expect(page.locator("#forgot-email")).toBeVisible();
    await expect(page.getByText("获取短信验证码")).toHaveCount(0);
    await expect(page.getByText("发送重置邮件")).toBeVisible();
    await page.getByText("返回登录").click();
    enabled = true;
    await page.getByText("忘记密码？").click();
    await page.getByText("使用手机号找回").click();
    await page.getByLabel("乐模号", { exact: true }).fill("player1");
    await page.getByLabel("已绑定手机号").fill("13800000000");
    await page.getByText("获取短信验证码").click();
    await expect(page.getByText("请先完成人机验证")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => performance.getEntriesByType("resource").some(r => r.name.includes("/_next/static/chunks/")))).toBe(true);
    await page.getByText("使用邮箱找回").click();
    await expect(page.locator("#forgot-email")).toBeVisible();
    await page.getByText("返回登录").click();
    await expect(page.locator("#login-email")).toBeVisible();
    expect(sends).toBe(2);
    await expect(phone).toHaveCount(0);
  });
}
