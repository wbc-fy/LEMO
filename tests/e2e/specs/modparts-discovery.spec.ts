/**
 * 改件发现页（/mod-parts）Batch 01 回归 + 视觉证据（2026-12-08 复审整改补测）
 *
 * 覆盖要求在 PR #128 复审里逐条点名：
 *   1) 360/390/430/768/1280/1440 六档宽度的网格列数、间距、封面比例与圆角；
 *   2) tab 与「清空搜索」的**真实触控热区**：先断言盒高 ≥44，再用 page.mouse 按坐标点
 *      边角（不是 element.click 的居中点），并确认旧的伪元素外扩写法已移除；
 *   3) 骨架屏与正式卡封面比一致（慢网：把列表请求挂起，先量骨架再放行量正式卡）；
 *   4) 默认 ModPartCard 变体不受影响（搜索页作者行仍有类型标签，无封面角标/头像）；
 *   5) 搜索 / 分页 / 筛选 / 返回保持（滚动位与已加载条数）；
 *   6) 列表零 GLB 请求（全程监听 resourceType/URL）。
 *
 * 证据（截图 + 首屏指标）写进 `e2e-artifacts/modparts-evidence/`，由 CI 的
 * 「改件发现页视觉证据」步骤上传为 artifact；目录已在 .gitignore，不提交源码仓库。
 */
import { restorePartKeyword, applyPartFilters, openPartFilters } from "../support/partFilters";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

const PAGE = "/mod-parts";
const GRID = ".lm-discovery__grid";
const CARD = ".lm-note";
const PER_PAGE = 24;

interface VpSpec {
  name: string;
  width: number;
  height: number;
  cols: number;
  /** 封面宽高比与模型库一致 */
  cover: number;
  colGap: number;
  rowGap: number;
}

const VIEWPORTS: VpSpec[] = [
  { name: "360", width: 360, height: 780, cols: 2, cover: 4 / 5, colGap: 6, rowGap: 8 },
  { name: "390", width: 390, height: 844, cols: 2, cover: 4 / 5, colGap: 6, rowGap: 8 },
  { name: "430", width: 430, height: 932, cols: 2, cover: 4 / 5, colGap: 6, rowGap: 8 },
  { name: "768", width: 768, height: 1024, cols: 3, cover: 4 / 5, colGap: 6, rowGap: 8 },
  { name: "1280", width: 1280, height: 900, cols: 4, cover: 4 / 5, colGap: 6, rowGap: 8 },
  { name: "1440", width: 1440, height: 900, cols: 4, cover: 4 / 5, colGap: 6, rowGap: 8 },
];

const EVIDENCE_DIR = join(process.env.E2E_REPO_ROOT || process.cwd(), "e2e-artifacts", "modparts-evidence");

/** 等首屏列表就绪：有卡或明确空态/错误 */
async function waitFirstPaint(page: import("@playwright/test").Page) {
  await expect(page.locator(`${CARD}, .lm-empty, .lm-discovery__error`).first()).toBeVisible({ timeout: 20_000 });
}

async function measureLayout(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const grid = document.querySelector(".lm-discovery__grid") as HTMLElement | null;
    const card = document.querySelector(".lm-note") as HTMLElement | null;
    const cover = card?.querySelector(".lm-cover") as HTMLElement | null;
    const pageEl = document.querySelector(".lm-page--discovery") as HTMLElement | null;
    if (!grid || !card || !cover || !pageEl) return null;
    const gs = getComputedStyle(grid);
    const cs = getComputedStyle(cover);
    const ps = getComputedStyle(pageEl);
    const gridBox = grid.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const coverBox = cover.getBoundingClientRect();
    const pageBox = pageEl.getBoundingClientRect();
    const pagePaddingLeft = Number.parseFloat(ps.paddingLeft);
    return {
      cols: gs.gridTemplateColumns.split(" ").filter(Boolean).length,
      rowGap: Number.parseFloat(gs.rowGap),
      colGap: Number.parseFloat(gs.columnGap),
      cardLeft: cardBox.left,
      cardTop: cardBox.top,
      gridLeft: gridBox.left,
      pagePaddingLeft,
      /** 版心内容左缘 = 版心盒左缘 + 左内边距 */
      pageContentLeft: pageBox.left + pagePaddingLeft,
      coverRatio: coverBox.width / coverBox.height,
      coverRadius: cs.borderRadius,
      cardRadius: getComputedStyle(card).borderRadius,
      cards: document.querySelectorAll(".lm-note").length,
    };
  });
}

// 翻到综合列表末页时模拟商品缩略图离线，测试环境不访问外部图床。
test.beforeEach(async ({ page }) => {
  await page.route("https://img.alicdn.com/bao/uploaded/**", route => route.abort());
  await page.route("https://img30.360buyimg.com/n7/**", route => route.abort());
});

test.describe("改件发现页 · 六档宽度的网格与封面比例", () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name}px：${vp.cols} 列 / 间距 ${vp.colGap}×${vp.rowGap} / 封面 4:5`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(PAGE);
      await waitFirstPaint(page);

      const m = await measureLayout(page);
      expect(m, "首屏应渲染出网格与卡片").not.toBeNull();
      expect(m!.cols, `${vp.name}px 列数`).toBe(vp.cols);
      expect(m!.colGap).toBeCloseTo(vp.colGap, 0);
      expect(m!.rowGap).toBeCloseTo(vp.rowGap, 0);
      expect(m!.cardLeft, `${vp.name}px 卡片左缘对齐版心`).toBeCloseTo(m!.pageContentLeft, 0);
      expect(m!.pagePaddingLeft).toBeCloseTo(16, 0);
      expect(m!.cardLeft).toBeCloseTo(Math.max(0, (vp.width - (vp.width < 960 ? 720 : 928)) / 2) + 16, 0);
      expect(m!.coverRatio, `${vp.name}px 封面宽高比`).toBeCloseTo(vp.cover, 2);
      expect(m!.coverRadius, `${vp.name}px 封面贴合卡片`).toBe("0px");
      expect(m!.cardRadius, `${vp.name}px 整卡圆角`).toBe("6px");
      expect(m!.cards).toBe(PER_PAGE);
    });
  }
});

test.describe("改件发现页 · 触控热区（真实坐标点击）", () => {
  /** 在盒子四角内缩 inset 处做命中测试：返回这些点是否都落在该元素（或其子树）上 */
  async function cornerHits(page: import("@playwright/test").Page, selector: string, inset = 4) {
    const box = await page.locator(selector).first().boundingBox();
    expect(box, `${selector} 应有可测盒`).not.toBeNull();
    const hits = await page.evaluate(
      ({ sel, box: b, inset: i }) => {
        const el = document.querySelector(sel) as Element | null;
        if (!el) return [];
        const pts: [number, number][] = [
          [b.x + i, b.y + i],
          [b.x + b.width - i, b.y + i],
          [b.x + i, b.y + b.height - i],
          [b.x + b.width - i, b.y + b.height - i],
        ];
        return pts.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return Boolean(hit && el.contains(hit));
        });
      },
      { sel: selector, box: box!, inset }
    );
    return { box: box!, hits };
  }

  test("tab 是 44px 实体热区：四角都能命中，点边角能切换，且不再用伪元素外扩", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    const sheet = await openPartFilters(page);
    const modelTab = sheet.getByRole("button", { name: "3D 体验", exact: true });
    await modelTab.hover();
    const box = (await modelTab.boundingBox())!;
    expect(box.height, "tab 实体高度必须 ≥ 44（触控下限）").toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThan(0);

    // 旧写法（40px + ::before inset:-2px 0）在横向滚动容器里会被裁切，已移除；
    // 若有人再写回来，这里会立刻红。
    const before = await modelTab.evaluate((el) => getComputedStyle(el, "::before").content);
    expect(before, "tab 不应再有伪元素热区").toBe("none");

    // 命中测试：盒子四角内缩 4px 仍应落在 tab 上（没有别的层挡住 / 没有被裁）
    const probe = await cornerHits(page, ".lm-filter-sheet__section:first-child .lm-discovery__cat:nth-child(2)");
    expect(probe.hits, "tab 四角都应命中自身").toEqual([true, true, true, true]);

    // 真实坐标：点盒子右上角内 6px（不是居中点）
    await page.mouse.click(box.x + box.width - 6, box.y + 6);
    await expect(modelTab).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "确认" }).click();
    await expect(sheet).toHaveCount(0);
    // Batch 02C 夹具含 2 件可预览 3D（其中 1 件 processedKey 已回写）；列表只给它们上「3D 体验」角标
    await expect(page.locator(CARD)).toHaveCount(2);
    await expect(page.locator(CARD).first().locator(".lm-note__kind")).toHaveText("3D 体验");

    // 再点另一个 tab 的左下角
    await openPartFilters(page);
    const photoTab = sheet.getByRole("button", { name: "图文展示", exact: true });
    await photoTab.hover();
    const pbox = (await photoTab.boundingBox())!;
    await page.mouse.click(pbox.x + 6, pbox.y + pbox.height - 6);
    await expect(photoTab).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "确认" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE);
  });

  test("搜索框 44px、清空按钮 44×44：四角命中且点内侧边缘能清空", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await restorePartKeyword(page);
    await page.goto(PAGE);
    await waitFirstPaint(page);

    const search = page.locator(".lm-discovery__search");
    const sbox = (await search.boundingBox())!;
    expect(sbox.height, "搜索框高度必须 ≥ 44").toBeGreaterThanOrEqual(44);

    const input = page.locator(".lm-search__input");
    await input.fill("星尘");
    const clear = page.getByRole("button", { name: "清空搜索" });
    const cbox = (await clear.boundingBox())!;
    expect(cbox.width).toBeGreaterThanOrEqual(44);
    expect(cbox.height).toBeGreaterThanOrEqual(44);
    // 清空按钮不应溢出搜索框高度（40px 搜索框 + 44px 按钮的旧组合会溢出 4px）
    expect(cbox.y).toBeGreaterThanOrEqual(sbox.y - 1);
    expect(cbox.y + cbox.height).toBeLessThanOrEqual(sbox.y + sbox.height + 1);

    const probe = await cornerHits(page, ".lm-search .lm-icon-btn");
    expect(probe.hits, "清空按钮四角都应命中自身（48×48 视觉之外没有死区）").toEqual([true, true, true, true]);

    // 点按钮左上内侧（图标在正中，边缘 6px 处仍必须可点）
    await page.mouse.click(cbox.x + 6, cbox.y + 8);
    await expect(input).toHaveValue("");
  });
});

test.describe("改件发现页 · 骨架屏与正式卡同比例", () => {
  test("慢网下 390 和 1280 骨架均为 4:5，放行后与正式封面一致", async ({ page }) => {
    // 用「可复位的闸门」把列表请求挂住：每次进入新视口前重新上闸，测完再放行。
    // 不要在中途 unroute——已挂起的 handler 会继续跑，再 fallback 就成了重复处理。
    let hold: Promise<void> | null = null;
    let release: (() => void) | null = null;
    const listRoute = (url: URL) => url.pathname.endsWith("/api/collections/mod_parts/records");
    await page.route(listRoute, async (route) => {
      if (hold) await hold;
      await route.fallback();
    });
    // 发现页会把已加载页写进 sessionStorage（返回保持）；不清掉的话第二次进页会直接还原内容，
    // 根本不出现骨架 —— 这不是 bug，是快照生效。骨架测量必须从"冷启动"开始。
    await page.addInitScript(() => {
      try {
        sessionStorage.clear();
      } catch {
        /* 隐私模式：清不掉也不影响本用例的冷启动（新文档本来就没有快照） */
      }
    });
    // 只统计**落在发现页模块内**的布局位移：顶栏/小乐等全站元素的异步位移与本批无关，
    // 混在一起会把"骨架→正式卡"这一段的读数冲掉。
    await page.addInitScript(() => {
      const w = window as unknown as { __discoveryCls: number };
      w.__discoveryCls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (shift.hadRecentInput) continue;
          const sources = (shift as unknown as { sources?: { node?: Node }[] }).sources || [];
          const root = document.querySelector(".lm-discovery");
          if (root && sources.some((s) => s.node && root.contains(s.node))) w.__discoveryCls += shift.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });

    for (const vp of [VIEWPORTS[1], VIEWPORTS[4]]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });

      await page.goto(PAGE);
      const skelCover = page.locator(".lm-discovery__skel-cover").first();
      await expect(skelCover, `${vp.name}px 骨架应可见`).toBeVisible();
      const skelGrid = await page.locator(GRID).first().evaluate((el) => {
        const box = el.getBoundingClientRect();
        return {
          left: box.left,
          cols: getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length,
        };
      });
      expect(skelGrid.cols, `${vp.name}px 骨架列数`).toBe(vp.cols);

      const sb = (await skelCover.boundingBox())!;
      expect(sb.width / sb.height, `${vp.name}px 骨架封面比`).toBeCloseTo(vp.cover, 2);
      const skelRadius = await skelCover.evaluate((el) => getComputedStyle(el).borderRadius);
      expect(skelRadius, `${vp.name}px 骨架圆角与正式一致`).toBe("0px");
      await expect(page.locator(".lm-discovery__skel").first()).toHaveCSS("border-radius", "6px");

      // 放行：骨架 → 正式卡。只量这一段的发现页内布局位移（骨架与正式卡同比例则应≈0）
      await page.evaluate(() => {
        (window as unknown as { __discoveryCls: number }).__discoveryCls = 0;
      });
      hold = null;
      release!();
      await expect(page.locator(CARD).first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      const transitionCls = await page.evaluate(
        () => (window as unknown as { __discoveryCls: number }).__discoveryCls || 0
      );
      expect(transitionCls, `${vp.name}px 骨架→正式卡的布局位移（应≈0）`).toBeLessThan(0.02);
      test.info().attach(`skeleton-transition-${vp.name}.json`, {
        body: JSON.stringify({ viewport: vp.name, discoveryCls: Number(transitionCls.toFixed(4)) }),
        contentType: "application/json",
      });

      const cb = (await page.locator(`${CARD} .lm-cover`).first().boundingBox())!;
      expect(cb.width / cb.height, `${vp.name}px 正式封面比与骨架一致`).toBeCloseTo(vp.cover, 2);
      const cardRadius = await page.locator(`${CARD} .lm-cover`).first().evaluate((el) => getComputedStyle(el).borderRadius);
      expect(cardRadius).toBe(skelRadius);
    }
  });
});

test.describe("改件发现页 · 默认变体与数据流", () => {
  test("搜索页的 ModPartCard 仍是默认变体（类型在作者行、无封面角标/头像）", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent("星尘")}`);
    const card = page.locator(".lm-grid-2col .lm-note").first();
    await expect(card).toBeVisible();
    await expect(card.locator(".lm-note__type")).toHaveText("图文展示");
    await expect(card.locator(".lm-note__kind")).toHaveCount(0);
    await expect(card.locator(".lm-note__avatar")).toHaveCount(0);
    // 无障碍名带类型（本批补的内容）
    await expect(card).toHaveAttribute("aria-label", new RegExp(`查看改件：.*（图文展示）$`));
  });

  test("搜索 / 分页 / 筛选 / 返回保持，全程零 GLB", async ({ page }) => {
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await restorePartKeyword(page);
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE);

    // 搜索（300ms 防抖）：只留命中项
    await page.locator(".lm-search__input").fill("星尘");
    await expect(page.locator(CARD)).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(CARD).first()).toHaveAttribute("aria-label", new RegExp(state.parts.search.title));

    // 清空恢复
    await page.getByRole("button", { name: "清空搜索" }).click();
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE);

    // 分页：加载更多 → 全量、无重复
    const more = page.getByRole("button", { name: /^加载更多（/ });
    await expect(more).toBeVisible();
    const total = Number((await more.textContent())!.match(/\/\s*(\d+)）/)?.[1] ?? "0");
    expect(total).toBeGreaterThan(PER_PAGE);
    await more.click();
    await expect(page.locator(CARD)).toHaveCount(total, { timeout: 20_000 });
    const labels = await page.locator(CARD).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") || ""));
    expect(new Set(labels).size).toBe(total);
    await expect(more).toHaveCount(0);

    // 筛选：3D 体验 → 夹具 2 件可预览 3D（含加工完成但键仍是 ticket 的一件）；图文展示 → 回到第一页
    await applyPartFilters(page, "3D 体验");
    await expect(page.locator(CARD)).toHaveCount(2, { timeout: 20_000 });
    await expect(page.locator(CARD).first().locator(".lm-note__kind")).toHaveText("3D 体验");
    await applyPartFilters(page, "图文展示");
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE, { timeout: 20_000 });
    // Batch 02C 角标降噪：图文作品不再默认挂「图文展示」角标（读屏语义仍在 aria-label）
    await expect(page.locator(CARD).first().locator(".lm-note__kind")).toHaveCount(0);
    await expect(page.locator(CARD).first()).toHaveAttribute("aria-label", /（图文展示）$/);

    // 品类筛选：全部作品 + 高达/机甲（夹具作品都在这个品类）→ 仍为第一页
    await applyPartFilters(page, "高达/机甲");
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE, { timeout: 20_000 });
    await applyPartFilters(page, "全部作品");
    await expect(page.locator(CARD)).toHaveCount(PER_PAGE, { timeout: 20_000 });

    // 列表阶段结束：这一段绝不允许出现 GLB 请求（详情页可能会按需取模型，不在本断言范围）
    expect(glb, `列表不应请求 GLB：${glb.slice(0, 3).join(", ")}`).toEqual([]);

    // 返回保持：记录滚动位与条数 → 进详情 → 返回后恢复
    /* Batch 02A 起，切条件期间列表上方会出现「正在按新条件加载…」条：
       它的插入/移除会被浏览器的滚动锚定抵消若干像素（CI 实测 640 → 605）。
       所以先等最新一次切换完全落定（旧内容标识与加载态都退场），再记录滚动位。 */
    await expect(page.locator(".lm-discovery__stale")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__loading")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 640));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(640);
    const before = await page.locator(CARD).count();
    const openedTitle = (await page.locator(CARD).nth(4).getAttribute("aria-label"))!.replace(/^查看改件：/, "").replace(/（.*）$/, "");
    await page.locator(CARD).nth(4).click();
    await expect(page).toHaveURL(/\/mod-parts\/[^/]+$/, { timeout: 20_000 });
    await expect(page.locator("h1.lm-title")).toHaveText(openedTitle, { timeout: 20_000 });
    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBeGreaterThanOrEqual(600);
    await expect(page.locator(CARD)).toHaveCount(before);
    await expect(page.locator(".lm-discovery__search")).toHaveCount(0);
  });
});

/**
 * 视觉证据：六档宽度的真实截图 + 首屏指标（图片请求 / GLB / CLS / 长任务 / 顶部占用）。
 * 只在 `E2E_EVIDENCE=1` 时跑（CI 的 evidence 步骤会设），避免本地全量跑时多花时间。
 */
test.describe("改件发现页 · 视觉证据", () => {
  test.skip(!process.env.E2E_EVIDENCE, "仅在 E2E_EVIDENCE=1 时采集证据");

  test("六档宽度截图 + 首屏指标写入 e2e-artifacts", async ({ page }) => {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const rows: Record<string, unknown>[] = [];

    // 观察器只装一次（addInitScript 每加一次都会在文档启动时各跑一遍，CLS 会重复累加）
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number; __long: number[]; __discoveryCls: number };
      w.__cls = 0;
      w.__long = [];
      w.__discoveryCls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) w.__cls += shift.value;
          const sources = ((shift as unknown as { sources?: { node?: Node }[] }).sources) || [];
          const root = document.querySelector(".lm-discovery");
          if (!shift.hadRecentInput && root && sources.some((s) => s.node && root.contains(s.node))) {
            w.__discoveryCls += shift.value;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          w.__long.push(Math.round(entry.duration));
        }
      }).observe({ type: "longtask", buffered: true });
    });

    for (const vp of VIEWPORTS) {
      const images: string[] = [];
      const glb: string[] = [];
      const onRequest = (req: import("@playwright/test").Request) => {
        const url = req.url();
        if (req.resourceType() === "image") images.push(url);
        if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
      };
      page.on("request", onRequest);

      const started = Date.now();
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(PAGE);
      await waitFirstPaint(page);
      await expect(page.locator(CARD)).toHaveCount(PER_PAGE);
      const readyMs = Date.now() - started;

      const layout = await measureLayout(page);
      const perf = await page.evaluate(() => {
        const w = window as unknown as { __cls: number; __long: number[]; __discoveryCls: number };
        const discovery = document.querySelector(".lm-discovery") as HTMLElement | null;
        const grid = document.querySelector(".lm-discovery__grid") as HTMLElement | null;
        return {
          cls: Number((w.__cls || 0).toFixed(4)),
          discoveryCls: Number((w.__discoveryCls || 0).toFixed(4)),
          longTasks: w.__long || [],
          headerHeight: discovery && grid ? Math.round(grid.getBoundingClientRect().top - discovery.getBoundingClientRect().top) : null,
          docHeight: document.documentElement.scrollHeight,
        };
      });

      await page.screenshot({ path: join(EVIDENCE_DIR, `${vp.name}.png`) });
      await page.screenshot({ path: join(EVIDENCE_DIR, `${vp.name}-full.png`), fullPage: true });

      rows.push({
        viewport: vp.name,
        cols: layout?.cols,
        coverRatio: layout ? Number(layout.coverRatio.toFixed(4)) : null,
        gutter: layout ? Math.round(layout.cardLeft) : null,
        imageRequests: images.length,
        glbRequests: glb.length,
        ...perf,
        readyMs,
      });
      page.off("request", onRequest);
    }

    writeFileSync(
      join(EVIDENCE_DIR, "metrics.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          commit: process.env.GITHUB_SHA || process.env.GITHUB_HEAD_SHA || "local",
          note: "E2E 夹具的封面是 1x1 PNG（体积/比例不代表线上），此处指标用于布局、请求数与 CLS 复核",
          rows,
        },
        null,
        2
      ),
      "utf8"
    );
    expect(rows).toHaveLength(VIEWPORTS.length);
  });
});

test("综合页在作品之后混排三个平台的商品，支持翻页和机娘筛选", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/mod-parts");
  await waitFirstPaint(page);
  const listings = page.locator("a.lm-market-part");
  await expect(listings).toHaveCount(0);
  await page.getByRole("button", { name: /^加载更多（/ }).click();
  await expect(page.locator(CARD)).toHaveCount(state.partsTotal);
  await expect(listings).toHaveCount(24);
  const taobao = listings.nth(1);
  await expect(taobao).toHaveAttribute("href", "https://item.taobao.com/item.htm?id=749470497278");
  await expect(taobao).toContainText("¥85");
  await expect(taobao).toContainText("参考价");
  await expect(listings.nth(2)).toHaveAttribute("data-category", "机娘");
  const via = page.locator('a.lm-market-part[data-via="true"]').first();
  await expect(via).toHaveAttribute("href", /^https:\/\/item\.taobao\.com\/item\.htm\?id=\d+$/);
  await expect(via).toHaveAttribute("rel", "noopener noreferrer nofollow");
  await expect(via).toContainText("女神装置");
  await expect(via).toContainText("参考价");
  await expect(via.locator(".lm-market-shop")).toContainText("店铺");
  await expect(via.locator(".lm-market-shop")).not.toContainText("可能含推广");
  await expect(via).toContainText("去淘宝看商品");
  const jd = listings.filter({ hasText: "海牛 HWS 配件包" }).first();
  await expect(jd).toHaveAttribute("href", "https://item.jd.com/10232108924443.html");
  await expect(jd).toContainText("去京东看价");
  await expect(jd).not.toContainText("¥");
  await expect(jd.locator("img")).toHaveAttribute("src", /^https:\/\/img30\.360buyimg\.com\//);
  await expect(page.locator(".lm-discovery__grid")).toHaveAttribute("data-waterfall", "");
  // 混排用微行跨度留白，按同一列相邻商品的实际边界验证间距。
  await expect(listings.first()).toHaveCSS("border-radius", "6px");
  await expect.poll(() => listings.evaluateAll(items => {
    const bottoms = new Map<number, number>();
    const gaps: number[] = [];
    for (const item of items) {
      const { left, top, bottom } = item.getBoundingClientRect();
      const previous = bottoms.get(left);
      if (previous !== undefined) gaps.push(Math.round(top - previous));
      bottoms.set(left, bottom);
    }
    return [...new Set(gaps)];
  })).toEqual([8]);
  const photos = await listings.locator(".lm-market-photo").evaluateAll(nodes =>
    nodes.map(node => node.clientWidth / node.clientHeight)
  );
  expect(photos[0]).toBeCloseTo(450 / 507, 1);
  expect(photos[2]).toBeCloseTo(1, 1);
  const first = listings.first();
  await expect(first).toHaveAttribute("href", "https://www.goofish.com/item?id=815651516492&categoryId=126860318");
  await expect(first).toContainText("¥25–30");
  await expect(first.locator("img")).toHaveAttribute("src", /^https:\/\/img\.alicdn\.com\//);
  await first.scrollIntoViewIfNeeded();
  await expect(first.locator("img")).toBeHidden();
  await expect(first.getByText("去闲鱼看商品", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /^更多商品/ }).click();
  await expect(listings).toHaveCount(48);
  await applyPartFilters(page, "机娘");
  await expect(listings).toHaveCount(24);
  await expect(page.locator('a.lm-market-part:not([data-category="机娘"])')).toHaveCount(0);
  await applyPartFilters(page, "3D 体验");
  await expect(listings).toHaveCount(0);
  await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件");
  await expect(page.locator(".lm-discovery__grid[data-waterfall]")).toHaveCount(0);
  await applyPartFilters(page, "图文展示");
  await expect(page.locator(CARD)).toHaveCount(7);
  await expect(listings).toHaveCount(24);
  await expect(page.locator('a.lm-market-part:not([data-category="机娘"])')).toHaveCount(0);
  await expect(page.locator(".lm-discovery__grid")).toHaveAttribute("data-waterfall", "");
});

test("外链来源与品类、排序叠加，切换平台和重置不残留结果", async ({ page }) => {
  await page.goto("/mod-parts");
  await waitFirstPaint(page);
  const listings = page.locator("a.lm-market-part");
  await applyPartFilters(page, "淘宝", "机娘");
  for (const sort of ["最新", "热门"]) {
    await page.getByRole("button", { name: sort, exact: true }).click();
    await expect(listings).toHaveCount(24);
    await expect(page.locator('a[data-market="taobao"][data-category="机娘"]')).toHaveCount(24);
    await expect(page.locator(CARD)).toHaveCount(0);
  }
  await applyPartFilters(page, "重置", "京东");
  await expect(page.locator('a[data-market="jd"]')).toHaveCount(24);
  await applyPartFilters(page, "闲鱼");
  await expect(page.locator('a[data-market="xianyu"]').first()).toBeVisible();
  await expect(page.locator('a[data-market="jd"]')).toHaveCount(0);
  await applyPartFilters(page, "重置");
  await expect(page.locator(CARD).first()).toBeVisible();
  await expect(listings).toHaveCount(0);
});
