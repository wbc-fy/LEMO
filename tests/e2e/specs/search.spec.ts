/**
 * 全局搜索（真实 UI + 真实 PB）：
 *   1) /search?q=星尘 命中改件与笔记，tab 切换只保留对应分组；
 *   2) 设计师分组服务端分页：第二页失败保留首屏、同页重试、追加后无重复（复审 P2.2）。
 */
import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";
import { pbRouteMatcher } from "../support/pb-route";

test("首页搜索返回按钮和手机返回都能退出，模型卡片使用第一张图", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const open = page.locator("button.lm-only-mobile[aria-label=搜索]");
  await open.click();
  await expect(page.locator(".lm-search-page input")).toBeVisible();
  await page.getByRole("button", { name: "返回上一页" }).click();
  await expect(page).toHaveURL("/");
  await open.click();
  await page.locator(".lm-search-page input").fill("御姐鸡娘");
  const first = page.locator('.lm-search-page__kits a[href="/kits/gallerykit00001"] img');
  await expect(first).toHaveAttribute("src", /front_.*thumb=640x0/);
  await expect.poll(() => first.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page).toHaveURL(/kits\/gallerykit00001$/);
  await page.goBack();
  await expect(first).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("移动端反复进入搜索，输入后轻点左上边缘仍能返回来源页", async ({ page }) => {
  await page.setViewportSize({ width: 373, height: 779 });
  const cdp = await page.context().newCDPSession(page);
  for (const [path, name] of [["/", "搜索"], ["/kits", "搜索模型"], ["/mod-parts", "搜索改件"]]) {
    await page.goto(path);
    for (const x of [7, 38]) {
      await page.getByRole("button", { name, exact: true }).filter({ visible: true }).first().click();
      await page.locator(".lm-search-page input").fill("星尘");
      await expect(page).toHaveURL(/search\?q=/);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: 24 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    }
  }
});

test("直接打开搜索，没有来源页时系统返回可以回首页", async ({ page }) => {
  await page.goto("/search");
  await expect.poll(() => page.evaluate(() => history.state?.lemoSearchRoot)).toBe(true);
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("历史回退无效时搜索页仍可退出", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.locator("button.lm-only-mobile[aria-label=搜索]").click();
  await expect(page.locator(".lm-search-page input")).toBeVisible();
  await page.evaluate(() => { window.history.back = () => {}; });
  await page.getByRole("button", { name: "返回上一页" }).click();
  await expect(page).toHaveURL("/");
});

test("模型库抽屉和排序菜单分别消耗一步返回，随后回到首页", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.goto("/kits");
  await page.getByRole("button", { name: "申请收录" }).click();
  const dialog = page.getByRole("dialog", { name: "申请收录" });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL("/kits");
  await page.getByRole("button", { name: /^排序，/ }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page).toHaveURL("/kits");
  await page.goBack();
  await expect(page).toHaveURL("/");
});

for (const [path, label, tab] of [["/kits", "模型", "models"], ["/mod-parts", "改件", "parts"]]) {
  test("探索进入独立搜索并默认选中" + label, async ({ page }) => {
    await page.goto(path);
    await page.getByRole("button", { name: "搜索" + label, exact: true }).click();
    await expect(page).toHaveURL("/search?tab=" + tab);
    const active = page.getByRole("tab", { name: label, exact: true });
    await expect(active).toHaveAttribute("aria-selected", "true");
    await page.locator(".lm-search-page input").fill(tab === "models" ? "御姐鸡娘" : "星尘");
    await expect(page).toHaveURL(/q=.+&tab=/);
    await expect(active).toHaveAttribute("aria-selected", "true");
    const result = tab === "models"
      ? page.locator('.lm-search-page__kits a[href="/kits/gallerykit00001"]')
      : page.getByRole("link", { name: "查看改件：" + state.parts.search.title });
    await expect(result).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(path);
  });
}

test("模型搜索在无精确结果时给出相近型号，切回精确结果时清除提示", async ({ page }) => {
  await page.goto("/search?tab=models");
  const input = page.locator(".lm-search-page input");
  await input.fill("图库测试机架");
  await expect(page.getByText(/未找到完全匹配的模型/)).toBeVisible();
  await expect(page.locator('.lm-search-page__kits a[href="/kits/gallerykit00001"]')).toBeVisible();
  await input.fill("御姐鸡娘");
  await expect(page.getByText("模型档案", {exact:true})).toBeVisible();
  await expect(page.getByText(/未找到完全匹配的模型/)).toHaveCount(0);
});

const DESIGNERS_QUERY = pbRouteMatcher("/api/lemo/designers/query");

test.describe("全局搜索", () => {
  test("关键词命中改件与笔记，tab 过滤不串组", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent("星尘")}`);

    const noteLink = page.getByRole("link", { name: `查看笔记：${state.posts.search.title}` });
    const partLink = page.getByRole("link", { name: `查看改件：${state.parts.search.title}` });

    // 综合 tab：两组都命中
    await expect(noteLink).toBeVisible();
    await expect(partLink).toBeVisible();

    // 笔记 tab：只有笔记
    await page.getByRole("tab", { name: "笔记" }).click();
    await expect(noteLink).toBeVisible();
    await expect(page.getByRole("link", { name: `查看改件：${state.parts.search.title}` })).toHaveCount(0);

    // 改件 tab：只有改件
    await page.getByRole("tab", { name: "改件" }).click();
    await expect(partLink).toBeVisible();
    await expect(page.getByRole("link", { name: `查看笔记：${state.posts.search.title}` })).toHaveCount(0);
  });

  test("大剑同时命中复合话题、改件英文简介与模型同义词", async ({ page }) => {
    const chunks: number[] = [];
    page.on("response", r => { if (r.url().includes("/_next/static/chunks/")) chunks.push(r.status()); });
    const session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    const indexed = page.waitForResponse(r => r.url().endsWith("/api/search/kits"));
    await page.goto("/search?q=" + encodeURIComponent("大剑"));
    await page.waitForFunction(() => "next" in window && Object.keys(document.querySelector("input") ?? {}).some(k => k.startsWith("__react")));
    expect(chunks).toContain(200);
    expect(chunks.every(status => status < 400)).toBe(true);
    expect((await indexed).status()).toBe(200);
    await expect(page.getByRole("link", { name: "查看笔记：" + state.posts.search.title })).toBeVisible();
    await expect(page.getByRole("link", { name: "查看改件：" + state.parts.search.title })).toBeVisible();
    await expect(page.locator('a[href="/kits/gallerykit00001"]')).toBeVisible();
  });

  test("设计师分页：第二页失败保留首屏，同页重试后追加无重复", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent(state.designers.keyword)}&tab=designers`);

    const rows = page.locator(".lm-search-page__designer");
    const total = state.designers.keywordTotal;
    await expect(rows).toHaveCount(state.designers.pageSize);

    let page2Requests = 0;
    await page.route(DESIGNERS_QUERY, async (route) => {
      const body = route.request().postDataJSON() as { page?: number } | null;
      if (body?.page === 2) {
        page2Requests += 1;
        // 第一次第二页失败；重试时放行真实响应（同一页）
        if (page2Requests === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, error: "E2E 注入第二页失败" }),
          });
          return;
        }
      }
      await route.fallback();
    });

    const more = page.getByRole("button", { name: `加载更多（${state.designers.pageSize}/${total}）` });
    await expect(more).toBeVisible();
    await more.click();

    // 失败：首屏 20 条保留，只留一个"更多设计师"重试入口
    await expect(rows).toHaveCount(state.designers.pageSize);
    const groupError = page.locator(".lm-search-page__group-error");
    await expect(groupError).toContainText("更多设计师加载失败");
    expect(page2Requests).toBe(1);

    // 同页重试（不再注入失败）→ 追加到全量，且没有重复
    await groupError.getByRole("button", { name: "重试" }).click();
    await expect(rows).toHaveCount(total);
    expect(page2Requests).toBe(2);
    const names = (await rows.locator(".lm-search-page__designer-name").allTextContents()).map((name) => name.trim());
    expect(names).toHaveLength(total);
    expect(new Set(names).size).toBe(total);
    await expect(page.getByRole("button", { name: /加载更多/ })).toHaveCount(0);
    await expect(groupError).toHaveCount(0);
  });
});

test("模型联想可直达，快捷筛选和纠错能撤销，乱码不补推荐", async ({ page }) => {
  await page.goto("/search?tab=models");
  const input = page.locator(".lm-search-page input");
  const results = page.locator(".lm-search-page__kits a");
  await input.fill("ziyougaoda");
  await expect(page.locator(".lm-search-page__suggest a").first()).toContainText("自由高达");
  await input.press("Escape");
  await expect(input).toHaveValue("ziyougaoda");
  await expect(page.getByRole("group", { name: "搜索建议" })).toHaveCount(0);
  await input.fill("自由高达");
  await input.press("Enter");
  await page.getByRole("group", { name: "模型快捷筛选" }).getByRole("button", { name: "RG", exact: true }).click();
  await expect(input).toHaveValue("自由高达 RG");
  await expect(page.locator('.lm-search-page__kits a[href="/kits/bandai002143383"]')).toBeVisible();
  await page.getByRole("button", { name: "撤销筛选", exact: false }).click();
  await expect(input).toHaveValue("自由高达");
  await input.fill("自游高达");
  await page.getByRole("button", { name: "仍搜原词" }).click();
  await expect(page.getByRole("link", { name: "申请收录模型" })).toBeVisible();
  await expect(results).toHaveCount(0);
  await page.getByRole("button", { name: "恢复智能匹配" }).click();
  await expect(results.first()).toContainText("自由高达");
  await input.fill("zzzzzqqq999");
  await expect(page.getByRole("link", { name: "申请收录模型" })).toBeVisible();
  await expect(results).toHaveCount(0);
});
