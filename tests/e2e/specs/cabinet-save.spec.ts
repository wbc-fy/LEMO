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
    await save("保存修改", "PATCH");
  });
}
