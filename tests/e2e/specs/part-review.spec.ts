import { expect, test } from "../support/fixtures";
import { loginAs, logout, settleFrames, state } from "../support/helpers";

test("图文作品在两个管理员入口均可审核，笔记为空时仍能验图放行", async ({ page, request }) => {
  const base = process.env.E2E_PB_URL!;
  const author = state.accounts.bob;
  const login = await request.post(base + "/api/collections/users/auth-with-password", {
    data: { identity: author.handle, password: author.password },
  });
  expect(login.ok()).toBeTruthy();
  const headers = { Authorization: (await login.json()).token };
  const collection = base + "/api/collections/mod_parts/records";
  const title = "测试图文改造作品";
  const created = await request.post(collection, {
    headers,
    multipart: {
      title, authorId: author.id, status: "pending", license: "online",
      effectPhotos: {
        name: "test.png", mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5sAAAAASUVORK5CYII=", "base64"),
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  const url = collection + "/" + (await created.json()).id;
  try {
    expect((await request.get(url)).status()).toBe(404);
    const chunks: number[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/_next/static/") && r.url().endsWith(".js")) chunks.push(r.status());
    });
    await page.setViewportSize({ width: 390, height: 820 });
    await loginAs(page, author);
    await page.goto("/me/parts");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(/无需重复提交/)).toBeVisible();
    await page.getByRole("button", { name: "刷新审核状态" }).click();
    await expect(page.getByRole("button", { name: "刷新审核状态" })).toBeEnabled();
    await page.goto("/publish/mod-part");
    await expect(page.getByText(/公开图文可能由阿里云 AI 审核/)).toBeVisible();
    await logout(page);
    await loginAs(page, state.accounts.tagReviewer);
    await page.goto("/admin");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    expect(chunks).toContain(200);
    const home = page.locator(".lm-adminhome");
    await home.getByRole("button", { name: /内容巡查/ }).click();
    const queue = page.getByRole("region", { name: "待审作品" });
    await expect(queue.getByText(title)).toBeVisible();
    await page.getByRole("button", { name: "返回台账" }).click();
    await home.getByRole("button", { name: /稿件处置/ }).click();
    await page.route("**/api/collections/mod_parts/records?*", (route) =>
      route.fulfill({ status: 500, json: { message: "临时读取失败" } }), { times: 1 });
    await page.getByRole("tab", { name: "待审稿件" }).click();
    await expect(queue.getByRole("alert")).toContainText("待审作品加载失败");
    await expect(queue.getByText("暂无待审作品")).toHaveCount(0);
    const refresh = queue.getByRole("button", { name: "刷新作品" });
    await refresh.click();
    await expect(queue.getByText(title)).toBeVisible();
    await expect(page.getByText("没有待审稿件")).toHaveCount(0);
    const approve = queue.getByRole("button", { name: "放行", exact: true });
    await expect(approve).toBeDisabled();
    await queue.getByRole("button", { name: /查看全部图片/ }).click();
    await expect(approve).toBeEnabled();
    for (const width of [360, 390, 960, 1280]) {
      await page.setViewportSize({ width, height: width === 360 ? 540 : 800 });
      await settleFrames(page);
      expect(await queue.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const event = (type: string, x = 0) => refresh.dispatchEvent(type, {
        pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
      });
      const color = await refresh.evaluate(el => getComputedStyle(el).backgroundColor);
      await event("pointerdown");
      await expect(refresh).toHaveCSS("scale", "0.98");
      await expect(refresh).toHaveCSS("background-color", color);
      await event("pointermove", 30);
      await expect(refresh).not.toHaveAttribute("data-lm-pressed", "");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await event("pointerdown");
      await expect(refresh).toHaveCSS("scale", "1");
      await event("pointercancel");
      await page.emulateMedia({ reducedMotion: "no-preference" });
    }
    await approve.click();
    await page.getByRole("dialog").getByRole("button", { name: "放行稿件" }).click();
    await expect(queue.getByText("暂无待审作品")).toBeVisible();
    expect((await request.get(url)).status()).toBe(200);
    expect(chunks.every(status => status < 400)).toBe(true);
  } finally {
    expect((await request.delete(url, { headers })).ok()).toBeTruthy();
  }
});
