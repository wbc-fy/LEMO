import { test, expect } from "../support/fixtures";

test.skip(process.env.E2E_SHARED_ACCOUNT !== "1", "仅在原站配对构建下执行");

test("国际站能读取工具站的预检拒绝响应，不会把登录凭据重定向到旧论坛", async ({ page }) => {
  const origin = process.env.E2E_COMMUNITY_URL!;
  const domestic = process.env.E2E_BASE_URL!;
  await page.goto(origin + "/me/settings");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const retired = await page.request.post(origin + "/v1/feed", { maxRedirects: 0 });
  expect(retired.status()).toBe(404);
  // 只传无效测试值。浏览器要能读取国内接口的拒绝响应，不能因 CORS 被拦或跳转。
  const codes = await page.evaluate(async base => {
    const headers = { Authorization: "Bearer invalid", "Content-Type": "application/json" };
    const read = (path: string, method = "GET") =>
      fetch(base + path, { method, headers, redirect: "error", credentials: "omit" }).then(r => r.status);
    return Promise.all([
      read("/api/cabinet/photos?id=invalid&edge=480&preview=1"),
      read("/api/mod-parts/play-url"),
      read("/api/mod-parts/upload-ticket", "POST"),
    ]);
  }, domestic);
  expect(codes).toEqual([400, 400, 401]);
});
