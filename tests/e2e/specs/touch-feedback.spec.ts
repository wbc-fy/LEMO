import { test, expect } from "../support/fixtures";
import { settleFrames } from "../support/helpers";

for (const width of [360, 390, 960, 1280]) {
  test("按压与取消保持图标底色和布局 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 360 ? 600 : 820 });
    const broken: string[] = [];
    page.on("response", response => {
      if (response.url().includes("/_next/static/") && response.status() >= 400) broken.push(response.url());
    });
    await page.goto("/help");
    await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
    expect(broken).toEqual([]);
    if (width < 960) {
      await page.getByRole("button", { name: "发布或上传" }).click();
      const sheet = page.locator(".lm-sheet");
      await sheet.locator(".lm-sheet__handle").click();
      await expect(sheet).toHaveAttribute("data-full", "true");
      await sheet.locator(".lm-sheet__handle").click();
      await expect(sheet).toHaveAttribute("data-full", "false");
    }
    const row = page.locator(width < 960 ? ".lm-sheet .lm-list-item" : ".lm-list-item").first();
    await expect(row).toBeVisible();
    await page.addStyleTag({ content: "* { transition: none !important }" });
    const sample = () => row.evaluate(el => [el, el.querySelector(".lm-list-item__icon")!].map(node => {
      const css = getComputedStyle(node);
      return [css.background, css.opacity, css.boxShadow, css.filter, css.translate, css.width, css.height];
    }));
    const initial = await sample();
    const event = (type: string, x = 0) => row.dispatchEvent(type, {
      pointerType: "touch", isPrimary: true, pointerId: 1, clientX: x,
    });
    await event("pointerdown");
    await expect(row).toHaveCSS("scale", "0.98");
    expect(await sample()).toEqual(initial);
    await event("pointermove", 20);
    await expect(row).not.toHaveAttribute("data-lm-pressed", "");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await event("pointerdown");
    await expect(row).toHaveCSS("scale", "1");
    await event("pointercancel");
    expect(await sample()).toEqual(initial);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => document.documentElement.setAttribute("data-lemo-quiet", ""));
    await event("pointerdown");
    await expect(row).toHaveCSS("scale", "1");
    await event("pointerup");
    await expect(row).not.toHaveAttribute("data-lm-pressed", "");
    expect(await sample()).toEqual(initial);
  });
}

test("先进入档案再切列表，想买清单返回保留最新视图", async ({ page }) => {
  await page.setViewportSize({width:390,height:820});
  await page.goto("/kits");
  await page.locator(".lm-library-open").first().click();
  await expect(page.locator(".lm-product-title")).toBeVisible();
  await page.goBack();
  await page.getByRole("button",{name:"切换到列表"}).click();
  await page.locator(".lm-catalog-actions").getByText("想买清单").click();
  await expect(page).toHaveURL(/\/kits\/watch$/);
  await page.goBack();
  await expect(page.locator(".lm-library-open").first()).toBeVisible();
  await expect(page.getByRole("button",{name:"切换到图鉴"})).toBeVisible();
});

test("长按历史词不选字，删除和重搜热区各自独立", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lemo.search.history.v1", JSON.stringify(["模型"])));
  await page.setViewportSize({width: 360, height: 660});
  await page.goto("/search");
  const word = page.locator(".lm-search-page__history-word").first();
  await expect(word).toHaveCSS("user-select", "none");
  const a = (await word.boundingBox())!;
  const b = (await page.locator(".lm-search-page__history-x").first().boundingBox())!;
  expect(Math.min(a.width, a.height, b.width, b.height)).toBeGreaterThanOrEqual(44);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x:a.x+15,y:a.y+20}]});
  await page.waitForTimeout(800); // 实际越过系统长按阈值
  await cdp.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
});

test("触屏单选菜单按住和滑走不展开，轻触、键盘仍可打开", async ({ page }) => {
  await page.setViewportSize({ width: 373, height: 779 });
  await page.goto("/kits");
  const trigger = page.getByRole("button", { name: /^厂商，/ });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  const box = (await trigger.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: typeof point[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [point]);
  await expect(trigger).toHaveAttribute("data-lm-pressed", "");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await touch("touchMove", [{ ...point, x: point.x + 90 }]);
  await touch("touchEnd", []);
  await expect(trigger).not.toHaveAttribute("data-lm-pressed", "");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".lm-catalog-actions a").first()).toBeInViewport();
  await touch("touchStart", [point]);
  await touch("touchEnd", []);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
});

test("厂商菜单在返回事件到达前重新打开，下一次系统返回只关闭菜单", async ({ page }) => {
  await page.setViewportSize({ width: 373, height: 779 });
  await page.goto("/kits");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  const trigger = page.getByRole("button", { name: /^厂商，/ });
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");

  // 只延后浏览器这一次返回，保留真正的历史遍历、popstate 与 Next 路由处理。
  const resume = await page.evaluateHandle(() => {
    const original = history.back;
    let requested = false;
    history.back = () => { requested = true; };
    return () => new Promise<void>((resolve, reject) => {
      history.back = original;
      if (!requested) return reject(new Error("菜单关闭时没有请求返回"));
      window.addEventListener("popstate", () => resolve(), { once: true });
      history.back();
    });
  });
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await resume.evaluate(run => run());
  await settleFrames(page);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menu", { name: "厂商" })).toBeVisible();
  await page.goBack();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/\/kits$/);
});
