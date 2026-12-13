/**
 * Batch 03A · 创作者索引视觉重构 E2E
 *
 * 覆盖：单列创作者卡片结构（头像/昵称/认证/关注/作品数/简介/最多 3 件代表作）、
 * 头像与代表作路由、关注独立交互（游客跳登录 / 登录后切换且不跳页 / 刷新后保持）、
 * 搜索与排序契约不变、超长昵称与简介截断、六档零横向溢出、列表零 GLB、
 * 以及「一次聚合查询、无 N+1」。
 */
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

const DESIGNERS = "/designers";
const QUERY = "/api/lemo/designers/query";

async function waitEntries(page: import("@playwright/test").Page) {
  await expect(page.locator(".lm-designers__entry").first()).toBeVisible({ timeout: 20_000 });
}

async function queryCount(page: import("@playwright/test").Page, run: () => Promise<void>) {
  const urls: string[] = [];
  const onRequest = (req: import("@playwright/test").Request) => {
    if (new URL(req.url()).pathname === QUERY) urls.push(req.url());
  };
  page.on("request", onRequest);
  await run();
  page.off("request", onRequest);
  return urls;
}

function cardByName(page: import("@playwright/test").Page, name: string) {
  return page.locator(".lm-designers__entry", { hasText: name });
}

test.describe("创作者索引 · 卡片结构与代表作（Batch 03A）", () => {
  test("认证只给 official；作品数/简介/代表作行结构与 4px 圆角", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DESIGNERS);
    await waitEntries(page);

    const certified = cardByName(page, state.creators.certified.name);
    await expect(certified).toBeVisible();
    await expect(certified.locator(".lm-badge--verify")).toHaveText(/官方认证/);
    // 认证创作者 = 推荐排序首位（服务端 existing 口径：official 优先）
    await expect(page.locator(".lm-designers__entry").first()).toContainText(state.creators.certified.name);

    // 头像/昵称都进公开主页
    await expect(certified.locator(`a[href="/u/${state.creators.certified.handle}"]`)).toHaveCount(2);
    // 关注是独立控件（不在链接里）
    expect(await certified.locator(".lm-designers__follow button").count()).toBe(1);
    expect(await certified.locator(".lm-designers__follow a").count()).toBe(0);

    // 公开作品数 + 代表作数量 = min(worksCount, 3)，且不伪造
    const worksCount = await certified.locator(".lm-designers__works-count").textContent();
    const count = Number((worksCount ?? "").match(/(\d+)/)?.[1] ?? -1);
    expect(count).toBeGreaterThan(0);
    const works = certified.locator("a.lm-designers__work");
    await expect(works).toHaveCount(Math.min(count, 3));
    const href = await works.first().getAttribute("href");
    expect(href).toMatch(/^\/mod-parts\/[^/]+$/);
    const radius = await works.first().locator(".lm-cover").evaluate((el) => getComputedStyle(el).borderRadius);
    expect(radius, "代表作 4px 小圆角").toBe("4px");

    // 认证只出现一次（夹具只有 1 位 official）
    await expect(page.locator(".lm-designers__entry .lm-badge--verify")).toHaveCount(1);
  });

  test("头像 → 公开主页、代表作 → 改件详情；返回后列表仍在", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DESIGNERS);
    await waitEntries(page);

    const certified = cardByName(page, state.creators.certified.name);
    await certified.locator("a.lm-designers__work").first().click();
    await expect(page).toHaveURL(/\/mod-parts\/[^/]+$/, { timeout: 20_000 });
    await expect(page.locator("h1.lm-title")).toBeVisible();
    await page.goBack({ waitUntil: "load" });
    await waitEntries(page);

    await cardByName(page, state.creators.certified.name)
      .locator(`a[href="/u/${state.creators.certified.handle}"]`)
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/u/${state.creators.certified.handle}$`), { timeout: 20_000 });
    await page.goBack({ waitUntil: "load" });
    await waitEntries(page);
  });
});

test.describe("创作者索引 · 关注与搜索排序（Batch 03A）", () => {
  test("游客点关注 → 进登录页（不跟随卡片导航）", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DESIGNERS);
    await waitEntries(page);
    await cardByName(page, state.creators.certified.name).locator(".lm-designers__follow button").click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });
  });

  test("登录后关注/取消关注：按钮态更新、URL 不变、刷新后保持", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, state.accounts.alice);
    await page.goto(DESIGNERS);
    await waitEntries(page);

    const card = cardByName(page, state.creators.certified.name);
    const button = card.locator(".lm-designers__follow button");
    await expect(button).toHaveText("关注");
    await button.click();
    await expect(button).toHaveText("已关注", { timeout: 20_000 });
    await expect(page).toHaveURL(/\/designers$/, { timeout: 10_000 });

    // 刷新后从服务端读回关注态
    await page.reload();
    await waitEntries(page);
    const afterReload = cardByName(page, state.creators.certified.name).locator(".lm-designers__follow button");
    await expect(afterReload).toHaveText("已关注", { timeout: 20_000 });

    await afterReload.click();
    await expect(afterReload).toHaveText("关注", { timeout: 20_000 });
  });

  test("搜索与作品数排序仍按服务端聚合契约工作", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DESIGNERS);
    await waitEntries(page);

    // 搜索：昵称精确命中一位
    const search = page.getByPlaceholder("搜索设计师、工作室");
    await search.fill(state.creators.certified.name);
    await expect(page.locator(".lm-designers__entry")).toHaveCount(1, { timeout: 20_000 });
    await expect(page.locator(".lm-designers__entry").first()).toContainText(state.creators.certified.name);

    // 清空 + 作品数排序：首位作品数应为全量最大
    await search.fill("");
    const sorted = page.waitForResponse((res) => res.url().includes(QUERY));
    await page.getByRole("button", { name: "作品数", exact: true }).click();
    await sorted;
    await expect
      .poll(async () => Number((await page.locator(".lm-designers__works-count").first().textContent())?.match(/(\d+)/)?.[1] ?? 0))
      .toBeGreaterThanOrEqual(3);
  });
});

test.describe("创作者索引 · 长文本与窄屏（Batch 03A）", () => {
  test("超长昵称/简介单行截断，普通创作者无认证", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(DESIGNERS);
    await waitEntries(page);
    await page.getByPlaceholder("搜索设计师、工作室").fill("超长昵称");
    await expect(page.locator(".lm-designers__entry")).toHaveCount(1, { timeout: 20_000 });

    const card = page.locator(".lm-designers__entry").first();
    await expect(card).toContainText(state.creators.long.name);
    await expect(card.locator(".lm-badge--verify")).toHaveCount(0);
    const truncated = await card.locator(".lm-designers__name").evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(truncated, "超长昵称应单行截断").toBe(true);
    const bioTruncated = await card.locator(".lm-designers__bio").evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(bioTruncated, "超长简介应单行截断").toBe(true);
    const box = (await card.boundingBox())!;
    expect(box.height, "截断后卡片不被文字撑高").toBeLessThan(220);
  });

  test("低速网络：先出骨架、响应后替换为卡片，不留旧态", async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname === QUERY,
      async (route) => {
        if (!held) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(DESIGNERS);
    // 聚合响应被挂起：先看到骨架，而不是空态
    await expect(page.locator(".lm-designers .lm-skel").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".lm-designers__entry")).toHaveCount(0);
    release();
    await waitEntries(page);
    await expect(page.locator(".lm-designers .lm-skel")).toHaveCount(0);
  });

  test("六档宽度零横向溢出；每页只发一次聚合查询、零 GLB", async ({ page }) => {
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });

    for (const vp of [
      { name: "360", width: 360, height: 780 },
      { name: "390", width: 390, height: 844 },
      { name: "430", width: 430, height: 932 },
      { name: "768", width: 768, height: 1024 },
      { name: "1280", width: 1280, height: 900 },
      { name: "1440", width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const queries = await queryCount(page, async () => {
        await page.goto(DESIGNERS);
        await waitEntries(page);
        await expect(page.locator(".lm-designers__entry")).toHaveCount(state.designers.pageSize);
      });
      expect(queries, `${vp.name}px 首屏应只有 1 次聚合查询（无 N+1）`).toHaveLength(1);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${vp.name}px 零横向溢出`).toBeLessThanOrEqual(0);
    }
    expect(glb, `创作者索引不应请求 GLB：${glb.slice(0, 3).join(", ")}`).toEqual([]);
  });
});

test.describe("创作者索引 · 发现页设计师 tab 统一（Batch 03A）", () => {
  test("tab 复用同一卡片（compact）：认证/关注在、代表作行不在；一次聚合查询", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const queries = await queryCount(page, async () => {
      await page.goto("/mod-parts");
      await expect(page.locator(".lm-note").first()).toBeVisible({ timeout: 20_000 });
      await page.getByRole("tab", { name: "设计师" }).click();
      await expect(page.locator(".lm-designers__entry--compact").first()).toBeVisible({ timeout: 20_000 });
    });
    expect(queries, "设计师 tab 只发一次聚合查询").toHaveLength(1);
    await expect(page.locator(".lm-designers__entry--compact").first()).toBeVisible();
    await expect(page.locator(".lm-designers__works")).toHaveCount(0);
    await expect(page.locator(".lm-designers__entry .lm-badge--verify")).toHaveCount(1);
    await expect(page.locator(".lm-designers__entry .lm-designers__follow button").first()).toBeVisible();
    // 与独立索引共用同一套结构类
    await expect(page.locator(".lm-designers__entry .lm-designers__nameline").first()).toBeVisible();
  });

  test("tab 的「全部设计师」进入独立索引页，设计语言一致", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/mod-parts");
    await expect(page.locator(".lm-note").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("tab", { name: "设计师" }).click();
    await page.getByRole("link", { name: /全部设计师/ }).click();
    await expect(page).toHaveURL(/\/designers$/, { timeout: 20_000 });
    await waitEntries(page);
    await expect(page.locator(".lm-designers__entry .lm-designers__works").first()).toBeVisible();
  });
});
