import { test, expect } from "../support/fixtures";
import { loginAs, logout, state } from "../support/helpers";

test("展台预览、入柜和单件海报切换", async ({ page }) => {
  async function searchAcrossTabs(query: string, top: number) {
    const bar = page.getByRole("tablist", { name: "展柜分区" });
    await bar.evaluate((el, y) => {
      window.scrollTo({ top: 0, behavior: "instant" });
      window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: "instant" });
    }, top);
    const start = await page.evaluate(() => window.scrollY);
    expect(start).toBeGreaterThan(0);
    const checkPosition = async () => {
      const pos = await bar.evaluate(async (el) => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return { y: window.scrollY, top: el.getBoundingClientRect().top };
      });
      expect(Math.abs(pos.y - start)).toBeLessThanOrEqual(1);
      expect(Math.abs(pos.top - top)).toBeLessThanOrEqual(1);
    };
    await tools.getByRole("button", { name: "搜索藏品" }).click();
    const input = tools.getByRole("searchbox");
    await input.fill(query);
    if (query === "补图") await expect(page.locator("[data-layout] article")).toHaveCount(1);
    else await expect(page.getByText("没有符合条件的藏品")).toBeVisible();
    await checkPosition();
    for (const name of ["虚拟收藏", "收藏集", "实体收藏"]) {
      const tab = bar.getByRole("tab", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await checkPosition();
    }
    await expect(input).toHaveValue(query);
    await expect(input).not.toBeFocused();
  }
  const broken: string[] = [];
  page.on("response", (r) => {
    if (r.url().includes("/_next/static/") && r.status() >= 400) broken.push(r.url());
  });
  await loginAs(page, state.accounts.alice);
  await page.goto("/cabinet");
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(broken).toEqual([]);
  const ownerTools = page.getByRole("group", { name: "展柜操作" });
  await ownerTools.getByRole("button", { name: "分享" }).click();
  const preview = page.getByRole("link", { name: "公开版" });
  await expect(ownerTools.getByRole("button", { name: "管理" })).toHaveCount(0);
  await expect(preview).toHaveAttribute(
    "href",
    "/u/" + state.accounts.alice.handle + "/cabinet",
  );
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  async function checkPreview() {
    await ownerTools.getByRole("button", { name: "分享" }).click();
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
  }
  for (const name of ["巡检机", "探索者"]) {
    await page
      .getByRole("button", { name: /^(拍照入柜|入柜)$/ })
      .first()
      .click();
    const input = page.locator("#item-name");
    await input.fill(name);
    await page.locator("input.lm-mpp-file-input").first().setInputFiles("public/toolbox/lm01-preview.webp");
    await expect(page.locator(".lm-mpp-thumb")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "保存入库", exact: true })).toBeInViewport();
    await page.locator("summary").filter({ hasText: "海报工坊" }).click();
    await page.getByRole("button", { name: "深空", exact: true }).click();
    await expect(page.getByRole("button", { name: "导出海报" })).toBeEnabled();
    await page.getByRole("button", { name: "保存入库", exact: true }).click();
    await expect(input).toBeHidden();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    if (name === "探索者") {
      await page.setViewportSize({ width: 390, height: 844 });
      const hero = page.getByRole("region", { name: "展柜资料" });
      const add = await ownerTools.getByRole("button", { name: "入柜" }).boundingBox();
      const pager = await hero.getByRole("group", { name: "作品浏览" }).boundingBox();
      expect((await hero.boundingBox())?.height).toBeCloseTo(334, 0);
      expect(add!.y + add!.height).toBeLessThanOrEqual((await hero.boundingBox())!.y);
      for (const name of ["分享", "入柜"]) {
        const action = page.getByRole("button", { name, exact: true });
        await expect(action).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(action).toHaveCSS("border-top-width", "0px");
        await expect(action).toHaveCSS("border-radius", "0px");
      }
      expect(pager!.width).toBeGreaterThan(88);
      const first = await page
        .getByRole("article")
        .filter({ has: page.getByRole("button", { name: /^藏品 / }) })
        .first()
        .boundingBox();
      expect(first?.x).toBe(16);
      expect(first?.width).toBe((page.viewportSize()!.width - 2 * 16 - 6) / 2);
      await page.getByRole("button", { name: "下一件镇柜作品" }).click();
      await expect(page.getByRole("heading", { name: "巡检机", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "上一件镇柜作品" }).click();
    }
    await ownerTools.getByRole("button", { name: "分享" }).click();
    await page.getByRole("button", { name: "海报工坊" }).click();
    await expect(page.getByRole("button", { name: "深空", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("button", { name: "导出海报" })).toBeEnabled();
    await expect(page.getByText("藏品已入库", { exact: true })).toHaveCount(0);
    const size = await page.locator("canvas[aria-label='" + name + "']").boundingBox();
    expect(size?.height).toBeLessThanOrEqual(560);
    await page
      .getByRole("region", { name: "藏品展台" })
      .screenshot({ path: "e2e-artifacts/stage.png", animations: "disabled" });
    await expect(page.locator("canvas[aria-label='" + name + "']")).toBeVisible();
    if (name === "巡检机") await page.getByRole("button", { name: /返回展柜/ }).click();
  }
  const studio = page.getByRole("dialog", { name: "海报工坊" });
  await studio.getByRole("button", { name: "下一件", exact: true }).click();
  await expect(studio.locator("canvas[aria-label]")).toHaveAttribute("aria-label", "巡检机");
  await studio.getByRole("button", { name: "日蚀" }).click();
  await studio.getByRole("button", { name: "上一件", exact: true }).click();
  await expect(studio.locator("canvas[aria-label]")).toHaveAttribute("aria-label", "探索者");
  await expect(studio.getByRole("button", { name: "深空" })).toHaveAttribute("aria-pressed", "true");
  const posterLayout = () => studio.locator("canvas[aria-label], button[aria-label='下一件'], button[aria-label='返回展柜']").evaluateAll(
    nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    }),
  );
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await expect(studio.getByRole("button", { name: "导出海报" })).toBeInViewport();
    const posterBefore = await posterLayout();
    for (const command of ["自动去底", "修整背景", "完成修整", "保留背景"]) {
      await studio.getByRole("button", { name: command, exact: true }).click();
      expect(await posterLayout()).toEqual(posterBefore);
      await expect(studio.getByRole("button", { name: "导出海报" })).toBeEnabled();
      expect(await posterLayout()).toEqual(posterBefore);
    }
    expect(await studio.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await page
      .getByRole("region", { name: "藏品展台" })
      .screenshot({ path: "e2e-artifacts/poster-" + width + ".png", animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(studio.locator("button canvas")).toHaveCount(5);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出海报" }).click();
  expect((await pending).suggestedFilename()).toBe("LEMO-藏品.png");
  await page.getByRole("button", { name: /返回展柜/ }).click();
  await expect(page.getByRole("button", { name: "布展", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "藏品 巡检机", exact: true }).click();
  await page.getByRole("button", { name: "放上展台" }).click();
  await expect(page.getByRole("heading", { name: "巡检机", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "镇柜之作" })).toHaveCount(1);
  await page.getByRole("button", { name: "全图", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "巡检机", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "铺满", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "下一件镇柜作品" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  // 预览与返回只在分享菜单出现，复用同一套公开展示和权限边界。
  const identity = page.getByRole("button", { name: "编辑展柜信息" });
  await identity.click();
  const settings = page.getByRole("dialog", { name: "展柜设置" });
  await settings.getByLabel("展柜名称").fill("试作工坊");
  await settings.getByLabel("展柜介绍").fill("记录第一台机甲");
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(identity).toHaveText("试作工坊");
  await expect(page.getByRole("button", { name: "预览访客视角" })).toHaveCount(0);
  await ownerTools.getByRole("button", { name: "分享" }).click();
  await page.getByRole("button", { name: "预览访客视角" }).click();
  await expect(page.getByRole("button", { name: "关于展柜" })).toHaveText("试作工坊");
  await expect(identity).toHaveCount(0);
  await expect(page.getByRole("button", { name: "入柜", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "返回我的展柜" })).toHaveCount(0);
  await ownerTools.getByRole("button", { name: "分享" }).click();
  await page.getByRole("button", { name: "返回我的展柜" }).click();
  await expect(identity).toHaveText("试作工坊");
  const addItem = page.getByRole("button", { name: "入柜", exact: true }).first();
  const virtual = page.getByRole("tab", { name: /虚拟收藏/ });
  await virtual.click();
  await addItem.click();
  await expect(page.locator("#item-name")).toBeVisible();
  await expect(page.locator('section[aria-label="展柜资料"]')).toHaveAttribute("data-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#item-name")).toBeHidden();
  await expect(virtual).toHaveAttribute("aria-selected", "true");
  await checkPreview();
  await page.getByRole("tab", { name: /实体收藏/ }).click();
  await addItem.click();
  await page.locator("#item-name").fill("补图测试");
  await page.getByRole("button", { name: "保存入库", exact: true }).click();
  await expect(page.locator("#item-name")).toBeHidden();
  await checkPreview();
  await page.getByRole("button", { name: "补充照片 补图测试" }).click();
  await expect(page.locator("#item-name")).toHaveValue("补图测试");
  await page
    .locator("input.lm-mpp-file-input")
    .first()
    .setInputFiles(["public/cabinet/gt.webp", "public/cabinet/blue.webp"]);
  await page.locator("summary").filter({ hasText: "海报工坊" }).click();
  await expect(page.getByRole("button", { name: "导出海报" })).toBeEnabled();
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.locator("#item-name")).toBeHidden();
  await page.reload();
  const tile = page.getByRole("article").filter({ has: page.getByRole("button", { name: "藏品 补图测试" }) });
  await expect(tile.getByLabel("2 张照片")).toBeVisible();
  const image = tile.locator("img");
  await expect(image).toHaveAttribute("src", /^\/api\/post-cover\/.+\?collection=owned_models$/);
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const path = (await image.getAttribute("src"))!;
  const small = await page.request.get(path, { maxRedirects: 0 });
  expect(small.status()).toBe(200);
  const source = await page.request.get(process.env.E2E_PB_URL + path.split("?")[0].replace("/api/post-cover/", "/api/files/owned_models/"));
  expect(source.status()).toBe(200);
  const originalBytes = (await source.body()).length;
  const previewBytes = (await small.body()).length;
  expect(previewBytes).toBeLessThan(originalBytes);
  console.log({ originalBytes, previewBytes });
  const cover = await tile.locator("img").boundingBox();
  expect(cover?.width).toBe(cover?.height);

  const cardButton = page.getByRole("button", { name: "藏品 巡检机", exact: true });
  const quickMenu = page.getByRole("dialog", { name: "藏品操作" });
  const firstCard = page.locator("[data-layout] article").first();
  await cardButton.hover();
  await page.mouse.down();
  await expect(quickMenu).toBeVisible();
  await page.mouse.up();
  await quickMenu.getByRole("button", { name: /^置顶/ }).click();
  await expect(firstCard.getByRole("button", { name: "藏品 巡检机" })).toBeVisible();
  await expect(firstCard.getByLabel("已置顶")).toBeVisible();
  await page.reload();
  await expect(firstCard.getByLabel("已置顶")).toBeVisible();
  await cardButton.click({ button: "right" });
  await quickMenu.getByRole("button", { name: /取消置顶/ }).click();
  await expect(firstCard.getByLabel("已置顶")).toHaveCount(0);
  await cardButton.press("Shift+F10");
  await quickMenu.getByRole("button", { name: "删除藏品" }).click();
  await page.getByRole("dialog", { name: "删除藏品？" }).getByRole("button", { name: "取消" }).click();
  await expect(quickMenu).toHaveCount(0);
  await expect(cardButton).toBeVisible();

  const tools = page.getByRole("group", { name: "藏品浏览工具" });
  const sorting = tools.getByRole("button", { name: /排序方式/ });
  await sorting.click();
  const sortPanel = page.getByRole("dialog", { name: "排序方式" });
  await expect(sortPanel.getByRole("button", { name: "最新入柜" })).toHaveAttribute("aria-pressed", "true");
  await sortPanel.getByRole("button", { name: "价格从低到高" }).click();
  await expect(sortPanel).toHaveCount(0);
  await expect(sorting).toHaveText("价格从低到高");
  await tools.getByRole("button", { name: /切换到紧凑陈列/ }).click();
  await tools.getByRole("button", { name: /切换到单列大图/ }).click();
  await expect(page.locator('[data-layout="single"]')).toBeVisible();
  await tools.getByRole("button", { name: /切换到画廊/ }).click();
  await tools.getByRole("button", { name: "筛选" }).click();
  const filters = page.getByRole("dialog", { name: "筛选藏品" });
  await filters.getByRole("button", { name: "堆积中" }).click();
  await filters.getByRole("button", { name: /查看.*件藏品/ }).click();
  await searchAcrossTabs("补图", 155);
  await tools.getByRole("button", { name: "取消" }).click();
  await checkPreview();
  await tile.getByRole("button", { name: "藏品 补图测试" }).click();
  const detail = page.getByRole("dialog", { name: "藏品详情" });
  const expand = detail.getByRole("button", { name: "全屏展示藏品详情" });
  const actions = detail.getByRole("group", { name: "藏品操作" });
  await expect(actions.getByRole("button", { name: "删除" })).toBeVisible();
  await actions.getByRole("button", { name: "编辑" }).click();
  await expect(page.locator("#item-name")).toHaveValue("补图测试");
  await page.keyboard.press("Escape");
  await tile.getByRole("button", { name: "藏品 补图测试" }).click();
  await expect(expand).toBeVisible();
  await detail.getByRole("tab", { name: /查看第 2 张图/ }).click();
  const original = detail.getByRole("button", { name: "查看第 2 张原图" });
  await expect(original).toHaveText("原图");
  await expect(original.locator("svg")).toHaveCount(0);
  await expect(original).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(detail.getByText("点图看原图")).toHaveCount(0);
  const pull = async (y: number, delta: number) => {
    await page.mouse.move(150, y);
    await page.mouse.down();
    await page.mouse.move(150, y + delta, { steps: 8 });
    await page.mouse.up();
  };
  // 等待切图与抽屉入场结束，再用稳定的照片坐标执行真实拖动。
  await expect(detail.getByRole("tab", { name: /查看第 2 张图/ })).toHaveAttribute("aria-selected", "true");
  await detail.evaluate(async el => {
    const animations = el.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity);
    await Promise.allSettled(animations.map(a => a.finished));
  });
  const frame = detail.locator(".lm-photo-frame");
  await frame.hover({ position: { x: 100, y: 64 } });
  const photo = await frame.boundingBox();
  await pull(photo!.y + 64, -100);
  await expect.poll(async () => (await detail.boundingBox())?.height).toBe(844);
  await expect(detail.getByRole("tab", { name: /查看第 2 张图/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  const neighbors = detail.getByRole("navigation", { name: "同柜藏品" });
  await expect(detail.getByRole("heading", { name: "补图测试" })).toBeVisible();
  await expect(detail.getByText("入柜日期")).toBeVisible();
  const detailLayout = async () => Promise.all([
    detail.locator(".lm-photo-frame").boundingBox(),
    detail.locator("h3").evaluate(el => el.getBoundingClientRect().top),
  ]);
  const detailBefore = await detailLayout();
  const initialActions = await actions.boundingBox();
  const initialNav = await neighbors.boundingBox();
  await page.screenshot({ path: "e2e-artifacts/detail-mobile.png", animations: "disabled" });
  await neighbors.scrollIntoViewIfNeeded();
  await expect(actions).toBeInViewport();
  expect((await actions.boundingBox())!.y).toBeLessThan(initialActions!.y);
  expect((await neighbors.boundingBox())!.y).toBeLessThan(initialNav!.y);
  await neighbors.getByRole("button", { name: "下一件藏品" }).click();
  expect(await detailLayout()).toEqual(detailBefore);
  await expect(detail.getByRole("heading", { name: "补图测试" })).toHaveCount(0);
  await neighbors.getByRole("button", { name: "上一件藏品" }).click();
  await expect(detail.getByRole("heading", { name: "补图测试" })).toBeVisible();
  await expect(detail.getByRole("tab", { name: /查看第 1 张图/ })).toHaveAttribute("aria-selected", "true");
  expect(await detailLayout()).toEqual(detailBefore);
  await pull(20, 90);
  await expect(expand).toBeVisible();
  await expect.poll(async () => (await detail.boundingBox())?.height).toBeLessThan(844);
  await page.keyboard.press("Escape");
  await logout(page);
  await page.goto("/u/" + state.accounts.alice.handle + "/cabinet");
  const banner = page.getByRole("region", { name: "展柜资料" });
  const tabs = page.getByRole("tablist", { name: "展柜分区" });
  await expect(tabs.getByRole("tab")).toHaveCount(3);
  await expect(tabs.getByRole("tab", { name: /实体收藏/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("img", { name: "镇柜之作" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^补充照片 / })).toHaveCount(0);
  await expect(cardButton).not.toHaveAttribute("aria-keyshortcuts", "Shift+F10");
  await cardButton.dispatchEvent("contextmenu", { button: 2 });
  await expect(quickMenu).toHaveCount(0);
  await expect(banner.getByRole("heading")).toHaveText("巡检机");
  await page.screenshot({ path: "e2e-artifacts/cabinet-visitor.png", animations: "disabled" });
  await expect(banner.getByRole("button", { name: "下一件镇柜作品" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "从展台撤下" })).toHaveCount(0);
  const title = await banner.getByRole("heading").innerText();
  await sorting.click();
  await expect(sortPanel).toBeVisible();
  await expect(sortPanel.getByRole("button", { name: /价格/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await tile.getByRole("button", { name: "藏品 补图测试" }).click();
  await expect(detail).toBeVisible();
  await expect(actions).toHaveCount(0);
  await page.keyboard.press("Escape");
  await searchAcrossTabs("无匹配的记录", 104);
  await expect(banner.getByRole("heading")).toHaveText(title);
  await tools.getByRole("button", { name: "取消" }).click();
  await expect(tile).toBeVisible();
  const height = await banner.evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(300);
  for (const name of [/虚拟收藏/, /收藏集/, /实体收藏/]) {
    const tab = tabs.getByRole("tab", { name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(banner.getByRole("heading")).toHaveText(title);
    expect(await banner.evaluate((el) => el.getBoundingClientRect().height)).toBe(height);
  }
  await expect(tabs.getByRole("tab", { name: /设计作品/ })).toHaveCount(0);
  await page.getByRole("button", { name: "分享", exact: true }).click();
  await page.getByRole("button", { name: "海报工坊" }).click();
  await expect(page.getByRole("dialog", { name: "海报工坊" })).toBeVisible();
  expect(broken).toEqual([]);
});
