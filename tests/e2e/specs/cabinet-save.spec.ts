import { test, expect } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

for (const width of [360, 390, 960, 1280]) {
  test(`新增和编辑藏品保存时只显示文字（${width}）`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
    await loginAs(page, state.accounts.raceNew);
    const chunks: number[] = [];
    page.on("response", r => { if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
    await page.goto("/cabinet");
    await page.waitForFunction(() => "next" in window);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(status => status === 200)).toBe(true);
    const name = "保存反馈" + width;
    const input = page.locator("#item-name");

    async function save(label: string, method: string) {
      // 暂停写请求，避免本地响应过快而错过保存状态。
      const records = "**/collections/owned_models/records" + (method === "POST" ? "*" : "/*");
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      await page.route(records, async route => {
        if (route.request().method() === method) await pending;
        await route.fallback();
      });
      try {
        await page.getByRole("button", { name: label, exact: true }).click();
        const busy = page.getByRole("button", { name: "保存中…", exact: true });
        await expect(busy).toBeDisabled();
        await expect(busy).toHaveAttribute("aria-busy", "true");
        await busy.screenshot({ path: "e2e-artifacts/cabinet-save-" + width + "-" + method + ".png" });
        await expect(busy.locator(".lm-btn__spinner")).toHaveCount(0);
      } finally {
        release();
      }
      await expect(input).toBeHidden();
    }

    await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
    await input.fill(name);
    await save("保存入库", "POST");
    await page.reload();
    await page.getByRole("button", { name: "补充照片 " + name, exact: true }).first().click();
    await input.fill(name + "修改");
    if (width === 390 || width === 1280) {
      await page.route("**/collections/owned_models/records/*", route => route.request().method() === "PATCH"
        ? route.fulfill({ status: 503, json: { message: "暂时不可用" } }) : route.fallback(), { times: 1 });
      await page.getByRole("button", { name: "保存修改", exact: true }).click();
      await expect(page.locator(".lm-toast").filter({ hasText: "文字草稿已存本机" })).toBeVisible();
      await expect(input).toHaveValue(name + "修改");
      await page.reload();
      await page.getByRole("button", { name: "补充照片 " + name, exact: true }).first().click();
      await expect(input).toHaveValue(name);
      const restore = page.getByRole("button", { name: "恢复文字草稿" });
      await expect(restore).toBeVisible();
      const background = () => restore.evaluate(el => getComputedStyle(el).backgroundColor);
      const before = await background();
      const press = (type: string, x = 0) => restore.dispatchEvent(type, {
        pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
      });
      await press("pointerdown");
      await expect(restore).toHaveCSS("scale", "0.98");
      expect(await background()).toBe(before);
      await press("pointermove", 30);
      await expect(restore).not.toHaveAttribute("data-lm-pressed", "");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await press("pointerdown");
      await expect(restore).toHaveCSS("scale", "1");
      await press("pointercancel");
      expect(await background()).toBe(before);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await restore.click();
      await expect(input).toHaveValue(name + "修改");
    }
    await save("保存修改", "PATCH");
  });
}

test("批量入柜部分断网，重试只上传待处理的一件", async ({ page }) => {
  await loginAs(page, state.accounts.raceNew);
  await page.goto("/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.getByRole("button", { name: "资料库与批量入柜" }).click();
  const dialog = page.getByRole("dialog", { name: "资料库与批量入柜" });
  const tiles = dialog.locator('button[aria-pressed="false"][aria-label]:enabled');
  const names: string[] = [];
  for (let i = 0; i < 2; i++) {
    await expect(tiles.first()).toBeVisible();
    names.push((await tiles.first().getAttribute("aria-label"))!);
    await tiles.first().click();
    await expect(dialog.getByText("已选 " + (i + 1) + " 款")).toBeVisible();
  }
  await page.getByRole("button", { name: "核对清单" }).click();
  const ids: string[] = [];
  await page.route("**/collections/owned_models/records*", async route => {
    const req = route.request();
    if (req.method() === "POST") {
      ids.push(req.postDataJSON().legacyId);
      if (ids.length === 2) return route.fulfill({ status: 503, json: { message: "临时故障" } });
    }
    await route.fallback();
  });
  await page.getByRole("button", { name: "确认入柜" }).click();
  await expect(page.locator(".lm-toast").filter({ hasText: "已入柜 1 款，1 款已存本机待上传" })).toBeVisible();
  await expect(page.getByText(/1 件待上传/)).toBeVisible();
  await page.getByRole("button", { name: "立即同步" }).click();
  await expect(page.getByText(/1 件待上传/)).toHaveCount(0);
  expect(ids).toHaveLength(3);
  expect(ids[1]).not.toBe(ids[0]);
  expect(ids[2]).toBe(ids[1]);
  for (const name of names) await expect(page.getByRole("button", { name: "藏品 " + name, exact: true })).toHaveCount(1);
  await page.reload();
  for (const name of names) await expect(page.getByRole("button", { name: "藏品 " + name, exact: true })).toHaveCount(1);
});
