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

test("两端匿名型号库、关键词检索与相似款共用公开目录，拒绝本站编号", async ({ request }) => {
  const read = async (origin: string) => {
    const resolved = await request.get(origin + "/api/kit-releases/resolve?key=bandai-4580886848690");
    expect(resolved.status()).toBe(200);
    expect(await resolved.json()).toEqual({
      key:"bandai-4580886848690",
      product:{ kitId:"releasekit00001", brand:"万代", productLine:"万代 · 高达" },
    });
    const lists = [];
    for (const keyword of ["", "图库测试机甲"]) {
      const result = await request.post(origin + "/api/search/kits", {
        data: { view: "library", page: 1, keyword, brand: "", grade: "", scale: "" },
      });
      expect(result.status()).toBe(200);
      const { facets } = await result.json();
      const ids = facets.map((row: { id: string }) => row.id);
      expect(ids).toContain("gallerykit00001");
      expect(ids.some((id: string) => id.startsWith("kit:"))).toBe(false);
      lists.push(ids);
    }
    const url = origin + "/api/kits/similar?id=";
    const response = await request.get(url + "gallerykit00001");
    expect(response.status()).toBe(200);
    expect((await request.get(url + "kit%3Asitefixture0001")).status()).toBe(404);
    return { lists, items: (await response.json()).items };
  };
  const full = await read(process.env.E2E_COMMUNITY_URL!);
  expect(await read(process.env.E2E_BASE_URL!)).toEqual(full);
});
