/**
 * 认证与会话（真实 UI + 真实 PB）：
 * 注册闭环（含自动登录）→ localStorage 持久化 → 刷新恢复 → 退出清场 → 再登录。
 */
import { expect, test } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test.describe("认证与会话", () => {
  test("注册 → 自动登录 → 刷新保持会话 → 退出 → 重新登录", async ({ page }) => {
    const user = state.newUser;

    await page.goto("/login");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    expect(await page.evaluate(() => performance.getEntriesByType("resource").some(
      (r) => r.name.includes("/_next/static/chunks/") && (r as PerformanceResourceTiming).responseStatus === 200,
    ))).toBe(true);
    await page.getByRole("tab", { name: "注册" }).click();
    await expect(page.getByText("我已满 18 周岁")).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "我已阅读并同意" })).not.toBeChecked();
    const form = page.locator("form.lm-auth__form");
    await form.getByLabel("用户名（LEMO号）").fill(user.handle);
    await form.getByLabel("密码", { exact: true }).fill(user.password);
    await form.getByLabel("确认密码").fill(user.password);
    const signup = form.getByRole("button", { name: "注册", exact: true });
    await signup.click();
    await expect(form.getByRole("alert")).toHaveText("请先阅读并同意隐私政策与用户协议");
    await form.getByLabel("用户名（LEMO号）").fill("lemo_13900000000");
    await signup.click();
    await expect(form.getByText("乐模号会公开显示，请勿使用手机号")).toBeVisible();
    await form.getByLabel("用户名（LEMO号）").fill(user.handle);
    await form.getByRole("button", { name: "《隐私政策》" }).click();
    await expect(page.getByRole("dialog")).toContainText("账号与安全");
    await expect(page.getByRole("dialog")).toContainText("注册确认和安全留存");
    await page.keyboard.press("Escape");
    await expect(form.getByLabel("用户名（LEMO号）")).toHaveValue(user.handle);
    await form.getByRole("checkbox", { name: "我已阅读并同意" }).check();
    await signup.click();
    const age = page.getByRole("dialog", { name: "请确认年龄" });
    await expect(age).toBeVisible({ timeout: 20000 });
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText("确认年龄", { exact: true })).toHaveCount(0);
    const welcome = page.locator(".lm-age-welcome");
    const centers = await welcome.locator("img, h1").evaluateAll(nodes => nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return rect.left + rect.width / 2;
    }));
    expect(centers).toHaveLength(2);
    expect(Math.abs(centers[0] - centers[1])).toBeLessThan(1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "确认年龄", exact: true }).click();
    await expect(age).toBeVisible();
    await page.reload();
    await age.getByRole("button", { name: "我已满 18 周岁" }).click();
    await expect(age).toHaveCount(0);

    await expect(page).toHaveURL(/\/me$/, { timeout: 20_000 });
    await expect(page.getByText(`LEMO号：${user.handle}`)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("lemo.pb.auth")))
      .not.toBeNull();

    // 刷新 = 只靠 localStorage 会话恢复，不重新登录
    await page.reload();
    await expect(page.getByText(`LEMO号：${user.handle}`)).toBeVisible();
    await expect(page).toHaveURL(/\/me$/);

    // 退出：清会话 + 置 out 标记（/me 变登录提示，而不是自动回落演示身份）
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("dialog").getByRole("button", {name:"取消"}).click();
    await expect(page.getByRole("button",{name:"退出登录"})).toBeFocused();
    await page.getByRole("button",{name:"退出登录"}).click();
    await page.getByRole("dialog").getByRole("button", {name:"确认退出"}).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem("lemo.pb.auth"))).toBeNull();
    await page.goto("/me");
    await expect(page.getByText("登录后查看「我的」")).toBeVisible();

    // 用同一账号重新登录（不再走注册）
    await page.goto("/login");
    const relogin = page.locator("form.lm-auth__form");
    await relogin.getByLabel("用户名 / 邮箱").fill(user.handle);
    await relogin.getByLabel("密码", { exact: true }).fill(user.password);
    await relogin.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(/\/me$/, { timeout: 20_000 });
    await expect(page.getByText(`LEMO号：${user.handle}`)).toBeVisible();

    // 仅操作此用例刚注册的临时账号，先取消，再确认。
    await page.getByRole("link", { name: /隐私与账号/ }).click();
    await page.getByRole("link", { name: "注销账号" }).click();
    await expect(page.getByText("注销 @" + user.handle)).toBeVisible();
    await page.getByLabel("当前密码").fill(user.password);
    await page.getByRole("checkbox", { name: /已了解注销/ }).check();
    const close = page.getByRole("button", { name: "申请注销" });
    await close.click();
    await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();
    await expect(close).toBeVisible();
    await close.click();
    await page.getByRole("dialog").getByRole("button", { name: "永久注销", exact: true }).click();
    await expect(page.getByRole("heading", { name: "账号已注销" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("lemo.pb.auth"))).toBeNull();
  });

  test("退出后登录页脚本晚到，原页面保持，重登与切号都使用当前账号", async ({ page }) => {
    test.setTimeout(120_000);
    const { raceOld: a, raceNew: b } = state.accounts;
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await loginAs(page, a);
    await logout(page);

    // 暂缓登录脚本。外层应能先应用「减少动效」偏好，服务端首屏仍留在原处。
    await page.evaluate(() => localStorage.setItem("lemo.experience.v1", JSON.stringify({ quiet: true })));
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let waiting = false;
    await page.route(/\/_next\/static\/chunks\/app\/login\/page-[^/]+\.js$/, async route => {
      waiting = true;
      await pending;
      await route.fallback();
    });

    await page.setViewportSize({ width: 390, height: 844 });
    let original;
    try {
      await page.goto("/login", { waitUntil: "commit" });
      original = await page.locator("main .lm-auth__brand").elementHandle();
      await expect.poll(() => waiting).toBe(true);
      await expect(page.locator("html")).toHaveAttribute("data-lemo-quiet", "", { timeout: 20_000 });
      await expect(page.locator(".lm-auth [role=status]")).toBeVisible();
      await expect(page.getByText("LEMO号：" + a.handle)).toHaveCount(0);
    } finally {
      release();
      await page.waitForLoadState("load");
    }

    const form = page.locator("form.lm-auth__form");
    await expect(form).toBeVisible();
    expect(await original.evaluate(node => node.isConnected)).toBe(true);
    await form.getByLabel("用户名 / 邮箱").fill(a.handle);
    await form.getByLabel("密码", { exact: true }).fill(a.password);
    await form.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(/\/me$/, { timeout: 20_000 });
    await expect(page.getByText("LEMO号：" + a.handle)).toBeVisible();
    const sessionId = () => page.evaluate(() => {
      const auth = JSON.parse(localStorage.getItem("lemo.pb.auth") || "{}");
      return auth.record?.id ?? auth.model?.id;
    });
    expect(await sessionId()).toBe(a.id);

    await logout(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAs(page, b);
    await page.reload();
    await expect(page.getByText("LEMO号：" + b.handle)).toBeVisible();
    await expect(page.getByText("LEMO号：" + a.handle)).toHaveCount(0);
    expect(await sessionId()).toBe(b.id);
    expect(errors).toEqual([]);
  });
});
