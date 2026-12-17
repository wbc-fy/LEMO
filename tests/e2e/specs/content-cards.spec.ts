import { expect, test } from "../support/fixtures";

for (const width of [390, 1280]) {
  test("内容卡片圆角与封面裁切 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const failedChunks: string[] = [];
    page.on("response", response => {
      if (response.url().includes("/_next/static/chunks/") && !response.ok()) failedChunks.push(response.url());
    });
    for (const [path, selector, media] of [
      ["/", "a.lm-note", ".lm-cover, .lm-note-paper"],
      ["/kits", ".lm-library-card", ".lm-library-art"],
      ["/mod-parts", ".lm-discovery__grid > .lm-note", ".lm-cover"],
    ]) {
      await page.goto(path);
      await page.waitForFunction(() => "next" in window);
      const item = page.locator(selector).first();
      await expect(item).toBeVisible();
      const desktopNote = path === "/" && width >= 960;
      await expect(item).toHaveCSS("border-radius", "6px");
      const grid = path === "/" ? page.locator(".lm-waterfall").filter({ has: page.locator(selector) }).first() : item.locator("..");
      await expect(grid).toHaveCSS("column-gap", "6px");
      await expect(grid).toHaveCSS("row-gap", "8px");
      const cover = item.locator(media).first();
      await expect(cover).toBeVisible();
      const radius = await cover.evaluate(el => getComputedStyle(el).borderRadius);
      expect(desktopNote ? ["6px"] : ["0px", "6px"]).toContain(radius);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath((path.slice(1) || "feed") + "-" + width + ".png") });
    }
    expect(failedChunks).toEqual([]);
  });
}
