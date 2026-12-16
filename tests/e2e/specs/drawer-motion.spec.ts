import { showPartTools } from "../support/partFilters";
import { test, expect } from "../support/fixtures";
import type { Page } from "@playwright/test";

async function visit(page: Page, path: string) {
  const broken: string[] = [];
  page.on("response", r => {
    if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url());
  });
  await page.goto(path);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(broken).toEqual([]);
}

for (const width of [390, 1280]) {
  test("筛选抽屉跟手、吸附和连续下拉 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await visit(page, "/mod-parts");
    await showPartTools(page);
    const open = page.locator(".lm-discovery__filter-open");
    await open.click();
    const sheet = page.locator(".lm-filter-sheet");
    await expect(sheet).toBeVisible();
    const height = async () => (await sheet.boundingBox())!.height;
    const settled = () => sheet.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => true));
    await settled();
    const rest = await height();
    const cdp = await page.context().newCDPSession(page);
    async function pull(dy: number) {
      const before = await height();
      const y = Math.round((await sheet.boundingBox())!.y + 24);
      const x = Math.round(width / 2);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 4; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + dy * i / 4 }] });
      }
      await expect(sheet).toHaveAttribute("data-dragging", "true");
      await expect.poll(height).toBeCloseTo(before - dy, 0);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await sheet.evaluate(el => {
      const heights: number[] = [];
      const sample = () => {
        heights.push(el.getBoundingClientRect().height);
        if (el.isConnected && heights.length < 120 && el.getBoundingClientRect().height < 844) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      Object.assign(el, { heights });
    });
    await pull(-56);
    await expect(sheet).toHaveAttribute("data-full", "true");
    await expect.poll(height).toBe(844);
    const heights = await sheet.evaluate(el => (el as HTMLElement & { heights: number[] }).heights);
    expect(heights.some(h => h > rest + 57 && h < 843)).toBe(true);
    await pull(44);
    await expect(sheet).toHaveAttribute("data-full", "false");
    await settled();
    expect(await height()).toBeCloseTo(rest, 0);
    await pull(44);
    await expect(sheet).toBeHidden();
    await open.click();
    await expect(sheet).toHaveAttribute("data-full", "false");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });
}

test("工作台从标签栏上拉占满，再下拉还原和折叠", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit(page, "/build/lm01");
  const grip = page.getByRole("separator", { name: "拖动调整面板高度" });
  await expect(grip).toBeVisible();
  const drag = async (dy: number) => {
    const y = (await grip.boundingBox())!.y + 10;
    await page.mouse.move(180, y);
    await page.mouse.down();
    await page.mouse.move(180, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const top = async () => (await grip.boundingBox())!.y;
  const rest = await top();
  await drag(-80);
  await expect.poll(top).toBeLessThan(2);
  await drag(60);
  await expect.poll(top).toBeCloseTo(844 * .58 + 1, 0);
  await drag(60);
  await expect.poll(top).toBeCloseTo(rest, 0);
});
