/**
 * 改件发现页排序（Batch 02A）E2E
 *
 * 覆盖任务书要求：
 *   - 跨页且计数不同的数据下，三种排序都是**全量服务端排序**（分页拼接 = 单请求全量顺序）；
 *   - 相同排序值下分页无重复、无遗漏（用作品 id 判断，不看标题）；
 *   - 只发白名单表达式，DOM 顺序 = 该次响应顺序（客户端没有二次排序）；
 *   - 快速切换排序 / 搜索 / 分类时旧响应不得覆盖新结果；
 *   - 返回详情页后排序条件与滚动位置恢复；
 *   - 列表零 GLB；
 *   - 设计师分类下不展示作品排序控件。
 *
 * 独立基准：匿名直读 PB（listRule 允许游客读已发布行），用同一个 sort 表达式取全量顺序，
 * 与被测 UI 的分页拼接结果对比 —— 这能同时证明「服务端在排」与「分页不重不漏」。
 */
import { applyPartFilters } from "../support/partFilters";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../support/fixtures";

test.beforeEach(async ({ page }) => {
  await page.route("https://img.alicdn.com/bao/uploaded/**", route => route.abort());
  await page.route("https://img30.360buyimg.com/n7/**", route => route.abort());
});
import { state } from "../support/helpers";

const LIST = "/api/collections/mod_parts/records";
const PAGE = "/mod-parts";
const PER_PAGE = 24;
/** 与 Batch 01 共用同一个 CI artifact 目录（workflow 的 modparts-evidence） */
const EVIDENCE_DIR = join(process.env.E2E_REPO_ROOT || process.cwd(), "e2e-artifacts", "modparts-evidence");
const EXPR = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
} as const;

interface PbRow {
  id: string;
  likeCount?: number;
  favoriteCount?: number;
  created?: string;
}

/** UI 上的卡片顺序（取 href 末尾的 PB id） */
async function cardIds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.locator(".lm-note").evaluateAll((els) =>
    els.map((el) => (el.getAttribute("href") || "").split("/").pop() || "")
  );
}

/** 卡片上的点赞数（夹具计数 ≤28，formatCount 不会缩写） */
async function cardLikes(page: import("@playwright/test").Page): Promise<number[]> {
  return page.locator(".lm-note__like").evaluateAll((els) =>
    els.map((el) => Number((el.textContent || "").replace(/[^\d]/g, "")))
  );
}

/** 独立基准：匿名直读 PB，按同一 sort 表达式取全量顺序 */
async function pbSorted(
  request: import("@playwright/test").APIRequestContext,
  sort: string,
  filter = 'status="published"'
): Promise<PbRow[]> {
  const url = new URL(LIST, process.env.E2E_PB_URL ?? "http://127.0.0.1:18090");
  url.searchParams.set("perPage", "100");
  url.searchParams.set("sort", sort);
  url.searchParams.set("filter", filter);
  url.searchParams.set("fields", "id,created,likeCount,favoriteCount");
  const res = await request.get(url.toString());
  expect(res.ok(), `PB 直读失败：${res.status()} ${await res.text()}`).toBeTruthy();
  const body = (await res.json()) as { items?: PbRow[] };
  return body.items ?? [];
}

async function waitFirstPaint(page: import("@playwright/test").Page) {
  await expect(page.locator(".lm-note, .lm-empty, .lm-discovery__error").first()).toBeVisible({ timeout: 20_000 });
}

/** 点排序并等对应 sort 表达式的响应；返回该响应的 id 顺序（= 服务端顺序） */
async function selectSort(
  page: import("@playwright/test").Page,
  label: string,
  expr: string
): Promise<string[]> {
  const button = page.locator(".lm-discovery__sort").getByRole("button", { name: label, exact: true });
  // 已经是当前排序时不会发请求（React 状态没变），直接返回当前 DOM 顺序
  if ((await button.getAttribute("aria-pressed")) === "true") return cardIds(page);
  const wait = page.waitForResponse((res) => {
    if (!res.url().includes(LIST)) return false;
    return new URL(res.url()).searchParams.get("sort") === expr;
  });
  await button.click();
  const res = await wait;
  const body = (await res.json()) as { items?: { id: string }[] };
  const ids = (body.items ?? []).map((row) => String(row.id));
  await expect
    .poll(() => cardIds(page), { message: `${label}：DOM 顺序应等于响应顺序` })
    .toEqual(ids);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  return ids;
}

test.describe("改件发现页 · 排序（Batch 02A）", () => {
  test("筛选紧跟热门，右侧进入认证专区，机体入口在最右", async ({ page }) => {
    await page.goto(PAGE);
    await waitFirstPaint(page);
    const bar = page.locator(".lm-discovery__sortrow");
    const link = bar.getByRole("link", { name: "认证设计师", exact: true });
    const filter = bar.getByRole("button", { name: "筛选", exact: true });
    await expect(filter.locator("svg")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "改件分区" })).toHaveCount(0);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const controls = [bar.getByRole("button", { name: "热门" }), filter, link, bar.locator(".lm-kit-open")];
      let right = 0;
      for (const control of controls) {
        await expect(control).toBeInViewport();
        const rect = (await control.boundingBox())!;
        expect(rect.x).toBeGreaterThanOrEqual(right);
        right = rect.x + rect.width;
        expect(right).toBeLessThanOrEqual(width);
      }
      await expect(bar).toHaveCSS("height", "44px");
    }
    await link.click();
    await expect(page.getByRole("heading", {name: "认证设计师", exact: true})).toBeVisible();
    await page.getByRole("link", {name: "返回改件"}).click();
    await expect(link).toBeVisible();
  });

  test("三个排序只发白名单表达式，DOM 顺序 = 响应顺序，选中态语义正确", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // 全程记录列表请求实际带的 sort 参数：任何白名单之外的值都会让本用例红
    const sentSorts: string[] = [];
    page.on("request", (req) => {
      if (!req.url().includes(LIST)) return;
      sentSorts.push(new URL(req.url()).searchParams.get("sort") ?? "");
    });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    await expect(page.locator(".lm-discovery > .lm-discovery__tabs, .lm-discovery__cats")).toHaveCount(0);
    const geometry = await page.evaluate(() => {
      const sort = document.querySelector(".lm-discovery__sort")!.getBoundingClientRect();
      const filter = document.querySelector(".lm-discovery__filter-open")!.getBoundingClientRect();
      const grid = document.querySelector(".lm-discovery__grid")!.getBoundingClientRect();
      return { sortH: sort.height, offset: filter.top - sort.top, gap: grid.top - sort.bottom };
    });
    expect(geometry.offset).toBe(0);
    expect(geometry.gap).toBeLessThanOrEqual(8);
    // 触控：排序栏的实体高度不压缩 44px 口径
    expect(geometry.sortH).toBeGreaterThanOrEqual(44);
    // 默认排序 = 综合（首屏第一次列表请求就该带综合表达式）
    expect(sentSorts[0]).toBe(EXPR.comprehensive);

    for (const [label, expr] of [
      ["综合", EXPR.comprehensive],
      ["最新", EXPR.latest],
      ["热门", EXPR.hot],
    ] as const) {
      const ids = await selectSort(page, label, expr);
      expect(ids, `${label} 首屏 24 条`).toHaveLength(PER_PAGE);
      for (const other of ["综合", "最新", "热门"].filter((name) => name !== label)) {
        await expect(
          page.locator(".lm-discovery__sort").getByRole("button", { name: other, exact: true })
        ).toHaveAttribute("aria-pressed", "false");
      }
      await expect(
        page.locator(".lm-discovery__sort").getByRole("button", { name: label, exact: true })
      ).toHaveAttribute("aria-pressed", "true");
    }

    // 只发白名单表达式：没有调用方拼接的原始字符串
    // 首屏已带综合（默认），再切最新/热门 ⇒ 至少 3 次列表请求；切回综合不会再发（状态没变）
    const allowed = new Set<string>(Object.values(EXPR));
    expect(sentSorts.length).toBeGreaterThanOrEqual(3);
    expect(new Set(sentSorts)).toEqual(new Set([EXPR.comprehensive, EXPR.latest, EXPR.hot]));
    expect(sentSorts.filter((value) => !allowed.has(value)), `出现白名单外的 sort：${sentSorts}`).toEqual([]);
  });

  test("热门：跨页拼接 = 全量单请求顺序，无重复无遗漏，点赞非递增", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "热门", EXPR.hot);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);

    const more = page.getByRole("button", { name: /^加载更多（/ });
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.locator(".lm-note")).toHaveCount(state.partsTotal, { timeout: 20_000 });

    const ids = await cardIds(page);
    const full = await pbSorted(request, EXPR.hot);
    const fullIds = full.map((row) => String(row.id));

    // 分页：无重复、无遗漏（按 id，不看标题）
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(fullIds));
    expect(ids).toHaveLength(state.partsTotal);
    // 全量服务端排序：两页拼接与单请求全量顺序完全一致
    expect(ids).toEqual(fullIds);

    // 独立于实现的属性：点赞非递增
    const likes = await cardLikes(page);
    for (let i = 1; i < likes.length; i += 1) {
      expect(likes[i], `第 ${i + 1} 张的点赞不应高于前一张`).toBeLessThanOrEqual(likes[i - 1]);
    }
    // 夹具保证点赞不同 → 热门序不应等于时间序
    expect(likes[0]).toBeGreaterThan(0);
  });

  test("综合与热门顺序不同：收藏优先确实在生效", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    const comprehensive = await selectSort(page, "综合", EXPR.comprehensive);
    const hot = await selectSort(page, "热门", EXPR.hot);
    const compFull = (await pbSorted(request, EXPR.comprehensive)).map((row) => String(row.id));
    const hotFull = (await pbSorted(request, EXPR.hot)).map((row) => String(row.id));

    // 首屏顺序 = 全量服务端顺序的前 24 条
    expect(comprehensive).toEqual(compFull.slice(0, PER_PAGE));
    expect(hot).toEqual(hotFull.slice(0, PER_PAGE));
    // 夹具保证两种排序不是同一顺序（收藏数 0..3 × 点赞数铺开）
    expect(comprehensive).not.toEqual(hot);
    expect(compFull).not.toEqual(hotFull);
  });

  test("最新：等于 -created,id 的全量顺序，且与热门不同", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    const latest = await selectSort(page, "最新", EXPR.latest);
    const latestFull = (await pbSorted(request, EXPR.latest)).map((row) => String(row.id));
    expect(latest).toEqual(latestFull.slice(0, PER_PAGE));

    const hot = await selectSort(page, "热门", EXPR.hot);
    expect(latest).not.toEqual(hot);
  });

  test("快切排序：先发的旧排序响应不得覆盖后选的结果", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 先切到最新（稳定态），再把「综合」这条请求挂住
    await selectSort(page, "最新", EXPR.latest);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const sort = new URL(route.request().url()).searchParams.get("sort");
        if (sort === EXPR.comprehensive && !held) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );

    await page.locator(".lm-discovery__sort").getByRole("button", { name: "综合", exact: true }).click();
    await expect.poll(() => held).toBe(true);
    // 旧请求还没回来就切回最新
    await page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true }).click();
    await expect
      .poll(() => cardIds(page))
      .toEqual((await pbSorted(request, EXPR.latest)).slice(0, PER_PAGE).map((row) => String(row.id)));

    // 放行迟到的综合响应：它必须被丢弃，顺序仍是「最新」
    release();
    await page.waitForTimeout(400);
    const after = await cardIds(page);
    expect(after).toEqual((await pbSorted(request, EXPR.latest)).slice(0, PER_PAGE).map((row) => String(row.id)));
    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("排序与关键词、类型组合：仍由服务端排序", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    /* 关键词「多品类」命中 13 件（Batch 02B 追加的两个品类作品），配合热门。
       注意：夹具里「分页作品」的作者名含"分页"，而作者名也参与关键词匹配，
       所以这里刻意用只出现在**标题**里的词，别拿设计师关键词做基准。 */
    const KEYWORD = "多品类";
    const keywordResp = page.waitForResponse(
      (res) => res.url().includes(LIST) && decodeURIComponent(res.url()).includes(KEYWORD)
    );
    await page.getByRole("button", { name: "页内筛选改件", exact: true }).click();
    await page.locator(".lm-search__input").fill(KEYWORD);
    await keywordResp;
    await expect(page.locator(".lm-note")).toHaveCount(13);
    const ids = await selectSort(page, "热门", EXPR.hot);
    expect(ids).toHaveLength(13);
    const expectIds = (
      await pbSorted(request, EXPR.hot, `status="published" && title~"${KEYWORD}"`)
    ).map((row) => String(row.id));
    expect(expectIds).toHaveLength(13);
    // 顺序 = 全量服务端顺序（13 件不足一页，无需翻页）
    expect(ids).toEqual(expectIds);

    // 3D 体验：当前关键词下没有 3D 作品 → 诚实空态（排序控件仍在，但列表为空）
    await applyPartFilters(page, "3D 体验");
    await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件");
    await expect(page.locator(".lm-discovery__sort")).toBeVisible();

    // 图文展示 + 最新：仍是同一组 13 件（关键词还在）
    await applyPartFilters(page, "图文展示");
    const photoIds = await selectSort(page, "最新", EXPR.latest);
    expect(photoIds).toHaveLength(13);
  });

  test("返回详情后：排序条件与滚动位置都恢复", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    const hotIds = await selectSort(page, "热门", EXPR.hot);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);

    await page.evaluate(() => window.scrollTo(0, 640));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(640);

    // Playwright 的 click 会先把目标滚进视口，直接点 nth(3) 会把"冻结位"改成自动滚动后的位置。
    // 先显式滚进视口 → 记下此刻的滚动位（= 点卡片时被冻结的值）→ 再点。
    const card = page.locator(".lm-note").nth(4);
    await card.scrollIntoViewIfNeeded();
    const frozenAt = await page.evaluate(() => window.scrollY);
    await card.click();
    await expect(page).toHaveURL(/\/mod-parts\/[^/]+$/, { timeout: 20_000 });
    await expect(page.locator("h1.lm-title")).toBeVisible();

    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);
    // 排序仍是热门（按钮态 + 列表顺序）
    await expect(page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect.poll(() => cardIds(page)).toEqual(hotIds);
    // 恢复是 rAF + 150ms 两次落位，读数要 poll（单次读可能撞在浏览器自身滚动恢复的中间态）
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(Math.max(0, frozenAt - 4));
  });

  test("设计师分类不展示排序控件；列表全程零 GLB", async ({ page }) => {
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(".lm-discovery__sort")).toBeVisible();
    await expect(page.locator(".lm-discovery__sort").getByRole("button")).toHaveCount(3);

    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".lm-discovery__sort")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__cats")).toHaveCount(0);

    await page.getByRole("button", { name: "返回作品" }).click();
    await expect(page.locator(".lm-discovery__sort")).toBeVisible();
    await expect(page.locator(".lm-note").first()).toBeVisible({ timeout: 20_000 });

    expect(glb, `列表不应请求 GLB：${glb.slice(0, 3).join(", ")}`).toEqual([]);
  });
});

/**
 * 排序态视觉证据（E2E_EVIDENCE=1 时随 CI 产出到 modparts-evidence artifact）：
 * 三档排序在移动/桌面的真实截图 + 每档的顺序摘要，便于复审时肉眼对照「服务端真在排」。
 */
test.describe("改件发现页 · 排序视觉证据", () => {
  test.skip(!process.env.E2E_EVIDENCE, "仅在 E2E_EVIDENCE=1 时采集证据");

  test("三档排序 × 两档视口截图与顺序摘要", async ({ page }) => {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const rows: Record<string, unknown>[] = [];
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });

    for (const vp of [
      { name: "390", width: 390, height: 844 },
      { name: "1280", width: 1280, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(PAGE);
      await waitFirstPaint(page);
      for (const [label, expr] of [
        ["综合", EXPR.comprehensive],
        ["热门", EXPR.hot],
        ["最新", EXPR.latest],
      ] as const) {
        const ids = await selectSort(page, label, expr);
        const likes = await cardLikes(page);
        await page.screenshot({ path: join(EVIDENCE_DIR, `sort-${vp.name}-${label}.png`) });
        rows.push({
          viewport: vp.name,
          sort: label,
          sortExpr: expr,
          pageSize: ids.length,
          firstIds: ids.slice(0, 3),
          likeHead: likes.slice(0, 6),
        });
      }
    }

    writeFileSync(
      join(EVIDENCE_DIR, "sort-metrics.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          commit: process.env.GITHUB_SHA || "local",
          note: "排序证据：每档顺序取自 UI 实渲染；夹具点赞数 0..28（formatCount 不缩写），可横向复核非递增",
          rows,
          glbRequests: glb.length,
        },
        null,
        2
      ),
      "utf8"
    );
    expect(rows).toHaveLength(6);
    expect(glb).toEqual([]);
  });
});
