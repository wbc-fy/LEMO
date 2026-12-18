/**
 * 改件发现页正确性整改（Batch 02A 复审，2026-12-08）
 *
 * 覆盖复审点名的缺陷场景：
 *   1) v1 旧快照必须迁移为 **latest**（Batch 01 的真实排序），恢复首帧不重拉，继续翻页同序；
 *   2) v2 快照 sort 非法 → 整份作废，按默认 conditions 重新拉取（不复用未知排序缓存）；
 *   3) 两页后进详情再返回：顺序/数量/loading/剩余页都正确（综合与热门各一例）；
 *   4) 排序请求挂起期间进详情再返回：快照不得错配（只写"最后归属明确"的条件）；
 *   5) 首屏真实失败 → 错误 + 重试，**不误报空态**；翻页失败不推进页码，重试读同一页；
 *   6) 跨页同值（同点赞/同收藏）组的决胜顺序与 ID 稳定性。
 *
 * 独立基准：匿名直读 PB（listRule 允许游客读已发布行），按同一 sort 表达式取全量顺序。
 */
import { applyPartFilters } from "../support/partFilters";
import { expect, test } from "../support/fixtures";

test.beforeEach(async ({ page }) => {
  await page.route("https://img.alicdn.com/bao/uploaded/**", route => route.abort());
  await page.route("https://img30.360buyimg.com/n7/**", route => route.abort());
});
import { state } from "../support/helpers";

const LIST = "/api/collections/mod_parts/records";
const PAGE = "/mod-parts";
const PER_PAGE = 24;
const V1_KEY = "lemo.modparts.discovery.v1";
const V2_KEY = "lemo.modparts.discovery.v2";
const EXPR = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
} as const;

interface PbRow {
  id: string;
  title?: string;
  created?: string;
  likeCount?: number;
  favoriteCount?: number;
}

async function pbRows(
  request: import("@playwright/test").APIRequestContext,
  opts: { sort?: string; filter?: string; perPage?: number } = {}
): Promise<PbRow[]> {
  const url = new URL(LIST, process.env.E2E_PB_URL ?? "http://127.0.0.1:18090");
  url.searchParams.set("perPage", String(opts.perPage ?? 100));
  url.searchParams.set("filter", opts.filter ?? 'status="published"');
  url.searchParams.set("fields", "id,title,created,likeCount,favoriteCount");
  if (opts.sort) url.searchParams.set("sort", opts.sort);
  const res = await request.get(url.toString());
  expect(res.ok(), `PB 直读失败：${res.status()} ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { items?: PbRow[] }).items ?? [];
}

async function cardIds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.locator(".lm-note").evaluateAll((els) =>
    els.map((el) => (el.getAttribute("href") || "").split("/").pop() || "")
  );
}

async function waitFirstPaint(page: import("@playwright/test").Page) {
  await expect(page.locator(".lm-note, .lm-empty, .lm-discovery__error").first()).toBeVisible({ timeout: 20_000 });
}

async function selectSort(page: import("@playwright/test").Page, label: string, expr: string): Promise<string[]> {
  const button = page.locator(".lm-discovery__sort").getByRole("button", { name: label, exact: true });
  if ((await button.getAttribute("aria-pressed")) === "true") return cardIds(page);
  const wait = page.waitForResponse(
    (res) => res.url().includes(LIST) && new URL(res.url()).searchParams.get("sort") === expr
  );
  await button.click();
  const res = await wait;
  const body = (await res.json()) as { items?: { id: string }[] };
  const ids = (body.items ?? []).map((row) => String(row.id));
  await expect.poll(() => cardIds(page)).toEqual(ids);
  return ids;
}

async function loadAll(page: import("@playwright/test").Page) {
  const more = page.getByRole("button", { name: /^加载更多（/ });
  await expect(more).toBeVisible();
  await more.click();
  await expect(page.locator(".lm-note")).toHaveCount(state.partsTotal, { timeout: 20_000 });
  return cardIds(page);
}

/** 进入第 n 张卡片的详情（先滚进视口，避免 Playwright 自动滚动改变冻结位） */
async function openDetail(page: import("@playwright/test").Page, n = 2) {
  const card = page.locator(".lm-note").nth(n);
  await card.scrollIntoViewIfNeeded();
  const frozenAt = await page.evaluate(() => window.scrollY);
  await card.click();
  await expect(page).toHaveURL(/\/mod-parts\/[^/]+$/, { timeout: 20_000 });
  await expect(page.locator("h1.lm-title")).toBeVisible({ timeout: 20_000 });
  return frozenAt;
}

test.describe("改件发现页 · 快照迁移与返回保持", () => {
  test("v1 快照迁移为 latest：恢复首帧不重拉，继续翻页仍是同一 latest 序", async ({ page, request }) => {
    const latestRows = await pbRows(request, { sort: EXPR.latest });
    const latestIds = latestRows.map((row) => String(row.id));
    const firstPage = latestRows.slice(0, PER_PAGE);
    /* 真实 v1 快照形状（Batch 01）：没有 sort、没有 totalPages */
    const v1 = {
      kind: "all",
      category: "",
      keyword: "",
      items: firstPage.map((row) => ({
        id: String(row.id),
        title: row.title ?? "",
        effectPhotos: [],
        authorId: "e2e",
        license: "online",
        kitIds: [],
      })),
      total: latestRows.length,
      page: 1,
      scroll: 0,
    };

    const sorts: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) sorts.push(new URL(req.url()).searchParams.get("sort") || "");
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, raw]) => window.sessionStorage.setItem(key, raw),
      [V1_KEY, JSON.stringify(v1)] as [string, string]
    );
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 迁移成 latest（不是默认的 comprehensive），且旧分页原样恢复
    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    expect(await cardIds(page)).toEqual(firstPage.map((row) => String(row.id)));
    // 恢复首帧不得重拉第一页（否则会用 page1 覆盖已恢复的快照）
    expect(sorts, `恢复首帧不应发列表请求：${sorts}`).toEqual([]);

    // 继续翻页 = 同一 latest 序的全量
    const all = await loadAll(page);
    expect(all).toEqual(latestIds);
    expect(sorts).toEqual([EXPR.latest]);
  });

  test("v2 快照 sort 非法 → 整份作废并按默认重新拉取（不复用未知排序缓存）", async ({ page }) => {
    const bogus = {
      kind: "all",
      category: "",
      keyword: "",
      sort: "popular", // 不在白名单
      items: [
        { id: "fake1", title: "不该出现的作品", effectPhotos: [], authorId: "x", license: "online", kitIds: [] },
      ],
      total: 1,
      page: 1,
      totalPages: 1,
      scroll: 0,
    };
    const sorts: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) sorts.push(new URL(req.url()).searchParams.get("sort") || "");
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, raw]) => window.sessionStorage.setItem(key, raw),
      [V2_KEY, JSON.stringify(bogus)] as [string, string]
    );
    await page.goto(PAGE);
    await waitFirstPaint(page);

    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "综合", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    await expect(page.locator("text=不该出现的作品")).toHaveCount(0);
    expect(sorts).toEqual([EXPR.comprehensive]);
  });

  test("热门两页后进详情返回：顺序/数量/loading/剩余页都正确", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "热门", EXPR.hot);
    const all = await loadAll(page);
    expect(all).toEqual((await pbRows(request, { sort: EXPR.hot })).map((row) => String(row.id)));

    const frozenAt = await openDetail(page, 2);
    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);

    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".lm-note")).toHaveCount(state.partsTotal);
    expect(await cardIds(page)).toEqual(all);
    // 返回后 loading 结束（不应残留"加载中…"）
    await expect(page.locator(".lm-discovery__loading")).toHaveCount(0);
    // 已到最后一页：不再提供加载更多
    await expect(page.getByRole("button", { name: /^加载更多（/ })).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(Math.max(0, frozenAt - 4));
  });

  test("默认综合一页后进详情返回：可继续加载更多且顺序不错", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "综合", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    const firstPage = await cardIds(page);
    expect(firstPage).toHaveLength(PER_PAGE);

    await openDetail(page, 2);
    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);

    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    expect(await cardIds(page)).toEqual(firstPage);
    await expect(page.locator(".lm-discovery__loading")).toHaveCount(0);
    // 还有剩余页：继续加载 → 全量顺序 = 服务端综合序
    const all = await loadAll(page);
    expect(all).toEqual((await pbRows(request, { sort: EXPR.comprehensive })).map((row) => String(row.id)));
  });

  test("排序请求挂起期间进详情再返回：不得出现错配快照", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    const latest = await selectSort(page, "最新", EXPR.latest);

    // 把「热门」这条请求挂住（用户已点了热门，但结果没回来）
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const sort = new URL(route.request().url()).searchParams.get("sort");
        if (sort === EXPR.hot && !held) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );
    await page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true }).click();
    await expect.poll(() => held).toBe(true);
    // 切换期间旧列表仍在，并在列表上方给出明确的"旧内容"标识
    await expect(page.locator(".lm-discovery__stale")).toContainText("正在按新条件加载");
    await expect(page.locator(".lm-note")).toHaveCount(latest.length);

    await openDetail(page, 2);
    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);
    release();
    await page.waitForTimeout(500);

    // 快照记录的是"最后归属明确"的 latest，不是未完成的 hot
    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".lm-note")).toHaveCount(latest.length);
    expect(await cardIds(page)).toEqual(latest);
    await expect(page.locator(".lm-discovery__loading")).toHaveCount(0);
  });
});

test.describe("改件发现页 · 失败与分页边界", () => {
  test("首屏真实失败：显示错误与重试，而不是误报空态", async ({ page }) => {
    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        if (fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入首屏失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await expect(page.locator(".lm-discovery__error")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".lm-discovery__error")).toContainText("改件加载失败");
    // 空态不能出现（那会被读成"还没有作品"）
    await expect(page.locator(".lm-empty")).toHaveCount(0);

    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE, { timeout: 20_000 });
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
  });

  test("翻页失败不推进页码：重试读同一页，不重复也不漏", async ({ page }) => {
    let failed = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const pageParam = new URL(route.request().url()).searchParams.get("page");
        if (pageParam === "2" && !failed) {
          failed = true;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入第二页失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);

    await page.getByRole("button", { name: /^加载更多（/ }).click();
    await expect(page.locator(".lm-discovery__error")).toContainText("加载更多失败");
    // 失败不推进页码：仍是第一页 24 条
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);

    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-note")).toHaveCount(state.partsTotal, { timeout: 20_000 });
    const ids = await cardIds(page);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids).size).toBe(state.partsTotal);
  });
});

test.describe("改件发现页 · 设计师索引与失败提示", () => {
  const DESIGNERS = "/api/lemo/designers/query";

  test("设计师请求被作品查询作废后，再次进入必须重新拉取（不得提前 return 出空态）", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let calls = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    await page.route(
      (url) => url.pathname.endsWith(DESIGNERS),
      async (route) => {
        calls += 1;
        if (calls === 1) await firstGate;
        await route.fallback();
      }
    );

    await page.goto(PAGE);
    await waitFirstPaint(page);
    await applyPartFilters(page, "设计师");
    await expect.poll(() => calls).toBe(1);

    /* 切回作品：作品查询会推进 seq，把这次设计师请求作废 */
    await page.getByRole("button", { name: "返回作品" }).click();
    await expect(page.locator(".lm-note").first()).toBeVisible({ timeout: 20_000 });

    /* 再进设计师：旧 pending 已随代次失效，必须重新发一次请求 */
    await applyPartFilters(page, "设计师");
    await expect.poll(() => calls, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);

    // 放行迟到的第一次请求：它必须被丢弃，不能顶掉第二次的结果
    releaseFirst();
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });
    // 不是"还没有公开作品的设计师"空态
    await expect(page.locator(".lm-empty__text")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
  });

  test("设计师成功缓存命中：不继承作品查询的错误态", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 先成功加载一次设计师索引（写入成功缓存）
    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });

    // 切回作品，并让这次作品请求失败一次
    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        if (fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入作品请求失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );
    await page.getByRole("button", { name: "返回作品" }).click();
    await expect(page.locator(".lm-discovery__error")).toContainText("改件加载失败", { timeout: 20_000 });

    // 再进设计师：命中成功缓存，必须清掉作品查询留下的错误态并直接展示列表
    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
    await expect(page.locator(".lm-empty__text")).toHaveCount(0);
  });

  test("设计师成功缓存命中：不等待在途的作品请求", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });

    // 切回作品并把这条作品请求挂住（不返回）
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        if (!held) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );
    await page.getByRole("button", { name: "返回作品" }).click();
    await expect.poll(() => held).toBe(true);

    // 作品请求还挂着：进设计师必须立刻显示缓存，且没有加载中/错误残留
    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 5_000 });
    await expect(page.locator(".lm-discovery__loading")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__stale")).toHaveCount(0);

    // 放行作品请求：不能在设计师列表上叠加作品结果或错误
    release();
    await page.waitForTimeout(400);
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible();
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
  });

  test("设计师索引真实失败：错误 + 重试，而不是空态", async ({ page }) => {
    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(DESIGNERS),
      async (route) => {
        if (fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入设计师索引失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await applyPartFilters(page, "设计师");

    await expect(page.locator(".lm-discovery__error")).toContainText("设计师加载失败", { timeout: 20_000 });
    await expect(page.locator(".lm-empty__text")).toHaveCount(0);

    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
  });
});

test.describe("改件发现页 · 新条件失败时的旧内容提示", () => {
  test("失败后不再显示'正在按新条件加载'，改为'上一次成功结果'并可重试恢复", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    const firstIds = await cardIds(page);
    expect(firstIds).toHaveLength(PER_PAGE);

    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const sort = new URL(route.request().url()).searchParams.get("sort");
        if (sort === EXPR.hot && fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入排序失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );

    await page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true }).click();
    await expect(page.locator(".lm-discovery__error")).toContainText("改件加载失败", { timeout: 20_000 });

    // 明确区分：这是"上一次成功结果"，不是"正在加载"
    await expect(page.locator(".lm-discovery__stale--error")).toContainText("当前展示的是上一次成功的结果");
    await expect(page.locator(".lm-discovery__stale")).toHaveCount(0);
    // 旧列表保留，仍是上一组条件的结果
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    expect(await cardIds(page)).toEqual(firstIds);

    // 重试 → 新条件生效，失败提示退场
    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-discovery__stale--error")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
    const hotIds = (await pbRows(request, { sort: EXPR.hot })).slice(0, PER_PAGE).map((row) => String(row.id));
    await expect.poll(() => cardIds(page), { timeout: 20_000 }).toEqual(hotIds);
  });
});

test.describe("改件发现页 · 快速混合切换", () => {
  test("排序/关键词/品类/类型连续快切：迟到的旧请求不得污染新结果", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "热门", EXPR.hot);

    /* 把「关键词=星尘 + 热门」这条请求挂住：它是随后所有快切之前的旧条件。
       用"星尘"而不是"分页"：Batch 02B 的多品类夹具作者名就叫「分页设计师」，
       而作者名也参与关键词匹配——拿"分页"做基准会把它们全都算进来。 */
    const KEYWORD = "星尘";
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const url = new URL(route.request().url());
        const filter = decodeURIComponent(url.searchParams.get("filter") ?? "");
        if (!held && filter.includes(KEYWORD) && url.searchParams.get("sort") === EXPR.hot) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );

    await page.getByRole("button", { name: "页内筛选改件", exact: true }).click();
    await page.locator(".lm-search__input").fill(KEYWORD);
    await expect.poll(() => held).toBe(true);

    /* 挂起期间连切：品类→机娘、类型→图文展示、再回全部作品。
       旧请求（无品类 + 关键词）若落地，会显示 1 张卡；新条件（星尘 ∩ 机娘）是 0 张。 */
    await applyPartFilters(page, "机娘");
    await applyPartFilters(page, "图文展示");
    await applyPartFilters(page, "全部作品");
    await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件", { timeout: 20_000 });

    // 放行迟到的旧请求：必须被所有权/代次校验丢弃
    release();
    await page.waitForTimeout(600);
    await expect(page.locator(".lm-note")).toHaveCount(0);
    await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件");
    await expect(
      page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("改件发现页 · 同值排序的稳定性", () => {
  test("跨页同值组：按收藏、创建时间、ID 完成决胜", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "热门", EXPR.hot);
    const ids = await loadAll(page);

    const rows = await pbRows(request);
    const byId = new Map(rows.map((row) => [String(row.id), row]));
    /* 找同点赞组（夹具把 i=22..25 压成同一个 8，跨两页） */
    const groups = new Map<number, string[]>();
    for (const id of ids) {
      const likes = Number(byId.get(id)?.likeCount ?? 0);
      groups.set(likes, [...(groups.get(likes) ?? []), id]);
    }
    const tied = [...groups.values()].filter((group) => group.length > 1).sort((a, b) => b.length - a.length)[0];
    expect(tied, "夹具应存在同点赞数的一组").toBeTruthy();
    expect(tied.length).toBeGreaterThanOrEqual(4);
    const positions = tied.map((id) => ids.indexOf(id));
    // 同值组跨页：首页 24 条里有、第 2 页里也有
    expect(positions.some((p) => p < PER_PAGE)).toBe(true);
    expect(positions.some((p) => p >= PER_PAGE)).toBe(true);

    // 组内顺序：收藏降序 → 创建时间降序 → id 升序
    const tieOrder = positions.sort((a, b) => a - b).map((p) => ids[p]);
    const expected = [...tied].sort((a, b) => {
      const ra = byId.get(a)!;
      const rb = byId.get(b)!;
      return (
        Number(rb.favoriteCount ?? 0) - Number(ra.favoriteCount ?? 0) ||
        String(rb.created ?? "").localeCompare(String(ra.created ?? "")) ||
        (a < b ? -1 : a > b ? 1 : 0)
      );
    });
    expect(tieOrder).toEqual(expected);
  });
});
