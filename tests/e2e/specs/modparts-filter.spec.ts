/**
 * 改件发现页 · 多品类筛选（Batch 02B）E2E
 *
 * 夹具（seed）：既有 28 件「高达/机甲」+ 追加 13 件（机娘 7 / 手办/雕像 6，共 41 件）。
 * 覆盖任务书第 7 节 11 项：
 *  1) 多品类 OR；2) 品类×关键词×类型×排序组合；3) 跨页筛选与排序一致；
 *  4) 草稿期间不发请求、确认后统一发；5) 取消不改变原条件；6) 重置与移除单个条件；
 *  7) v1/v2/v3 快照迁移与返回恢复；8) 快切筛选旧响应不覆盖；
 *  9) 失败保留旧列表 + 重试；10) 设计师 Tab 无筛选控件；11) 零 GLB。
 *
 * 独立基准：匿名直读 PB（listRule 允许游客读已发布行）按相同 filter/sort 取全量顺序。
 */
import { applyPartFilters, showPartTools } from "../support/partFilters";
import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

test.beforeEach(async ({ page }) => {
  await page.route("https://img.alicdn.com/bao/uploaded/**", route => route.abort());
  await page.route("https://img30.360buyimg.com/n7/**", route => route.abort());
});

const LIST = "/api/collections/mod_parts/records";
const PAGE = "/mod-parts";
const PER_PAGE = 24;
const V1_KEY = "lemo.modparts.discovery.v1";
const V2_KEY = "lemo.modparts.discovery.v2";
const V3_KEY = "lemo.modparts.discovery.v3";
const SORT = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
} as const;
const CAT = { machine: "机娘", figure: "手办/雕像", mecha: "高达/机甲" };

interface PbRow {
  id: string;
  title?: string;
  category?: string;
  created?: string;
  likeCount?: number;
}

async function pbRows(
  request: import("@playwright/test").APIRequestContext,
  opts: { filter?: string; sort?: string; perPage?: number } = {}
): Promise<PbRow[]> {
  const url = new URL(LIST, process.env.E2E_PB_URL ?? "http://127.0.0.1:18090");
  url.searchParams.set("perPage", String(opts.perPage ?? 100));
  url.searchParams.set("filter", opts.filter ?? 'status="published"');
  url.searchParams.set("fields", "id,title,category,created,likeCount");
  if (opts.sort) url.searchParams.set("sort", opts.sort);
  const res = await request.get(url.toString());
  expect(res.ok(), `PB 直读失败：${res.status()} ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { items?: PbRow[] }).items ?? [];
}

const idsOf = (rows: PbRow[]) => rows.map((row) => String(row.id));

async function cardIds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.locator(".lm-note").evaluateAll((els) =>
    els.map((el) => (el.getAttribute("href") || "").split("/").pop() || "")
  );
}

async function waitFirstPaint(page: import("@playwright/test").Page) {
  await expect(page.locator(".lm-note, .lm-empty, .lm-discovery__error").first()).toBeVisible({ timeout: 20_000 });
  await showPartTools(page);
}

function filterOpenButton(page: import("@playwright/test").Page) {
  return page.locator(".lm-discovery__filter-open");
}

function sheet(page: import("@playwright/test").Page) {
  return page.locator(".lm-filter-sheet");
}

async function openFilter(page: import("@playwright/test").Page) {
  await showPartTools(page);
  await filterOpenButton(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { name: "模型品类" })).toBeVisible();
}

/** 抽屉里点一个品类（草稿态，不提交） */
async function toggleInSheet(page: import("@playwright/test").Page, label: string) {
  await sheet(page).getByRole("button", { name: label, exact: true }).click();
}

async function confirmFilter(page: import("@playwright/test").Page) {
  await sheet(page).getByRole("button", { name: "确认", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
}

async function selectCategories(page: import("@playwright/test").Page, labels: string[]) {
  await openFilter(page);
  for (const label of labels) await toggleInSheet(page, label);
  await confirmFilter(page);
}

/** 等一次列表响应（按其 filter 里的品类子串匹配），返回响应 id 顺序 */
async function waitListByFilter(page: import("@playwright/test").Page, mustContain: string) {
  const res = await page.waitForResponse((r) => {
    if (!r.url().includes(LIST)) return false;
    return decodeURIComponent(r.url()).includes(mustContain);
  });
  const body = (await res.json()) as { items?: { id: string }[] };
  return (body.items ?? []).map((row) => String(row.id));
}

test.describe("改件发现页 · 多品类筛选（Batch 02B）", () => {
  test("作品类型和品类同时确认、取消与重置", async ({ page }) => {
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(".lm-discovery > .lm-discovery__tabs, .lm-discovery__cats")).toHaveCount(0);
    await applyPartFilters(page, "图文展示", CAT.machine);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");
    await openFilter(page);
    await toggleInSheet(page, "3D 体验");
    await toggleInSheet(page, "全部");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await openFilter(page);
    for (const name of ["图文展示", CAT.machine]) {
      await expect(sheet(page).getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    }
    await toggleInSheet(page, "重置");
    await confirmFilter(page);
    await expect(filterOpenButton(page)).toHaveAccessibleName("筛选");
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
  });

  test("多品类 OR：只出所选两个品类，且明显少于全部", async ({ page, request }) => {
    const machine = await pbRows(request, { filter: `status="published" && category="${CAT.machine}"` });
    const figure = await pbRows(request, { filter: `status="published" && category="${CAT.figure}"` });
    const all = await pbRows(request);
    expect(machine.length).toBe(7);
    expect(figure.length).toBe(6);
    expect(all.length).toBe(state.partsTotal);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    const responseIds = waitListByFilter(page, CAT.machine);
    await selectCategories(page, [CAT.machine, CAT.figure]);
    const replayed = await responseIds;

    await expect(page.locator(".lm-note")).toHaveCount(machine.length + figure.length);
    const ids = await cardIds(page);
    expect(ids).toEqual(replayed);
    expect(new Set(ids)).toEqual(new Set([...idsOf(machine), ...idsOf(figure)]));
    // OR 结果不包含任何"高达/机甲"作品
    const mechaIds = new Set(idsOf(await pbRows(request, { filter: `status="published" && category="${CAT.mecha}"` })));
    expect(ids.some((id) => mechaIds.has(id))).toBe(false);
    // 入口角标 + 已生效条件
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");
    await expect(page.locator(".lm-discovery__filter-open")).toHaveAccessibleName(/筛选，[^、]+、[^、]+$/);
  });

  test("品类 × 关键词 × 作品类型 × 排序：组合条件仍走服务端", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectCategories(page, [CAT.machine, CAT.figure]);

    // 排序：最新（筛选条件下仍由服务端排序）
    const sorted = page.waitForResponse((r) => {
      if (!r.url().includes(LIST)) return false;
      const url = new URL(r.url());
      return url.searchParams.get("sort") === SORT.latest && decodeURIComponent(r.url()).includes(CAT.machine);
    });
    await page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true }).click();
    const sortedBody = await (await sorted).json();
    const expected = await pbRows(request, {
      filter: `status="published" && (category="${CAT.figure}" || category="${CAT.machine}")`,
      sort: SORT.latest,
    });
    expect((sortedBody.items ?? []).map((r: PbRow) => String(r.id))).toEqual(idsOf(expected));

    // 关键词：多品类 + "E2E 多品类"
    await page.getByRole("button", { name: "搜索改件", exact: true }).click();
    await page.locator(".lm-search__input").fill("多品类");
    await expect.poll(() => cardIds(page)).toEqual(idsOf(expected));

    // 作品类型：3D 体验（机娘/手办里没有 3D 作品 → 诚实空态）；图文展示回到 13 件（两个品类）
    await applyPartFilters(page, "3D 体验");
    await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件");
    await applyPartFilters(page, "图文展示");
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
  });

  test("筛选下的跨页顺序与服务端全量一致（机娘 + 高达 = 35 件）", async ({ page, request }) => {
    const filterExpr = `status="published" && (category="${CAT.mecha}" || category="${CAT.machine}")`;
    const expected = await pbRows(request, { filter: filterExpr, sort: SORT.hot });
    expect(expected.length).toBe(35);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectCategories(page, [CAT.machine, CAT.mecha]);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE, { timeout: 20_000 });
    // 热门排序：同样在筛选结果内生效
    const hotResp = page.waitForResponse((r) => {
      if (!r.url().includes(LIST)) return false;
      return new URL(r.url()).searchParams.get("sort") === SORT.hot;
    });
    await page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true }).click();
    await hotResp;
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);

    await page.getByRole("button", { name: /^加载更多（/ }).click();
    await expect(page.locator(".lm-note")).toHaveCount(expected.length, { timeout: 20_000 });
    const ids = await cardIds(page);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(idsOf(expected));
  });

  test("抽屉草稿：点选期间不发列表请求，取消/关闭不改变已生效条件", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectCategories(page, [CAT.machine]);
    await expect(page.locator(".lm-note")).toHaveCount(7);

    /* 记录列表请求：草稿期间必须是 0 次 */
    const listRequests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) listRequests.push(decodeURIComponent(req.url()));
    });

    await openFilter(page);
    await toggleInSheet(page, CAT.figure); // 草稿里加上手办
    await toggleInSheet(page, CAT.machine); // 草稿里再去掉机娘
    await page.keyboard.press("Escape"); // 取消
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(listRequests, `草稿/取消期间不应发列表请求：${listRequests}`).toEqual([]);
    // 已生效条件不变（仍只有机娘 7 件）
    await expect(page.locator(".lm-note")).toHaveCount(7);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("1");
    await expect(page.locator(".lm-discovery__filter-open")).toHaveAccessibleName(/筛选，[^、]+$/);
    await expect(filterOpenButton(page)).toHaveAccessibleName("筛选，" + CAT.machine);

    // 再次打开：草稿回到"已生效条件"（机娘），而不是上次取消的草稿
    await openFilter(page);
    await expect(sheet(page).getByRole("button", { name: CAT.machine, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(sheet(page).getByRole("button", { name: CAT.figure, exact: true })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });

  test("确认才提交：一次请求、条件为两个品类的 OR", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(decodeURIComponent(req.url()));
    });
    await openFilter(page);
    await toggleInSheet(page, CAT.machine);
    await toggleInSheet(page, CAT.figure);
    await confirmFilter(page);
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain(`category="${CAT.figure}" || category="${CAT.machine}"`);
    expect(requests[0]).toContain('status="published"');
  });

  test("重置只清品类维度；已生效条件可单独移除", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    // 先设置关键词与排序，验证重置不碰它们
    await page.getByRole("button", { name: "搜索改件", exact: true }).click();
    await page.locator(".lm-search__input").fill("多品类");
    await page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true }).click();
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });

    await selectCategories(page, [CAT.machine, CAT.figure]);
    await expect(page.locator(".lm-note")).toHaveCount(13);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");

    // 抽屉内重置 + 确认 = 清空品类，但关键词/排序/一级类型保留
    await openFilter(page);
    await sheet(page).getByRole("button", { name: "重置", exact: true }).click();
    await confirmFilter(page);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__cat")).toHaveCount(0);
    await expect(page.locator(".lm-search__input")).toHaveValue("多品类");
    await expect(page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // 单独移除：选两个后点掉其中一个
    await selectCategories(page, [CAT.machine, CAT.figure]);
    await applyPartFilters(page, CAT.machine);
    await expect(filterOpenButton(page)).toHaveAccessibleName("筛选，" + CAT.figure);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("1");
    await expect(page.locator(".lm-note")).toHaveCount(6, { timeout: 20_000 });
  });

  test("多次打开抽屉可追加品类，取消不改变已生效条件", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await applyPartFilters(page, CAT.machine);
    await expect(page.locator(".lm-note")).toHaveCount(7, { timeout: 20_000 });
    await applyPartFilters(page, CAT.figure);
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");
    // 抽屉打开后看到的是同一份状态
    await openFilter(page);
    await expect(sheet(page).getByRole("button", { name: CAT.machine, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(sheet(page).getByRole("button", { name: CAT.figure, exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    // 取消不改条件
    await expect(page.locator(".lm-note")).toHaveCount(13);
  });
});

/**
 * 02B 视觉证据（E2E_EVIDENCE=1 时随 CI 产出到 modparts-evidence artifact）：
 * 折叠态（筛选入口和已选数量）与抽屉态（多选草稿）各一屏。
 */
test.describe("改件发现页 · 多品类筛选视觉证据", () => {
  test.skip(!process.env.E2E_EVIDENCE, "仅在 E2E_EVIDENCE=1 时采集证据");

  test("390/1280 两档：入口、已生效条件、抽屉草稿", async ({ page }) => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(process.env.E2E_REPO_ROOT || process.cwd(), "e2e-artifacts", "modparts-evidence");
    fs.mkdirSync(dir, { recursive: true });
    const rows: Record<string, unknown>[] = [];
    /* 每次进页都要冷启动：否则上一档留下的返回态（已选品类）会被恢复，
       第二档的抽屉草稿就从"已生效条件"开始，确认后不是 13 件 */
    await page.addInitScript(() => {
      try {
        sessionStorage.clear();
      } catch {
        /* 隐私模式：新文档本来就没有快照 */
      }
    });

    for (const vp of [
      { name: "390", width: 390, height: 844 },
      { name: "1280", width: 1280, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(PAGE);
      await waitFirstPaint(page);

      // 入口态：筛选按钮（无已选）
      await page.screenshot({ path: path.join(dir, `filter-${vp.name}-entry.png`) });

      // 抽屉态：机娘 + 手办（草稿，未提交）
      await openFilter(page);
      await toggleInSheet(page, CAT.machine);
      await toggleInSheet(page, CAT.figure);
      await page.screenshot({ path: path.join(dir, `filter-${vp.name}-sheet.png`) });
      const sheetInfo = await page.evaluate(() => {
        const sheet = document.querySelector(".lm-filter-sheet") as HTMLElement | null;
        const body = document.querySelector(".lm-sheet__body") as HTMLElement | null;
        return {
          sheetHeight: sheet ? Math.round(sheet.getBoundingClientRect().height) : null,
          sheetBottom: sheet ? Math.round(window.innerHeight - sheet.getBoundingClientRect().bottom) : null,
          bodyOverflowY: body ? getComputedStyle(body).overflowY : null,
          chips: [...document.querySelectorAll(".lm-filter-sheet__chips .lm-discovery__cat")].map((el) => ({
            label: (el.textContent || "").trim(),
            pressed: el.getAttribute("aria-pressed") === "true",
            height: Math.round(el.getBoundingClientRect().height),
          })),
        };
      });
      await confirmFilter(page);
      await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
      // 已生效态：入口角标和无障碍名称
      await page.screenshot({ path: path.join(dir, `filter-${vp.name}-applied.png`) });
      const applied = await page.evaluate(() => ({
        badge: document.querySelector(".lm-discovery__filter-count")?.textContent ?? null,
        filters: document.querySelector(".lm-discovery__filter-open")?.getAttribute("aria-label"),
        filterOpenHeight: Math.round(document.querySelector(".lm-discovery__filter-open")?.getBoundingClientRect().height ?? 0),
      }));
      rows.push({ viewport: vp.name, sheet: sheetInfo, applied });
    }

    fs.writeFileSync(
      path.join(dir, "filter-metrics.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          commit: process.env.GITHUB_SHA || "local",
          note: "02B 证据：入口/抽屉/已生效三态；抽屉与筛选入口的热区高度随图可核（44px 口径）",
          rows,
        },
        null,
        2
      ),
      "utf8"
    );
    expect(rows).toHaveLength(2);
  });
});

test.describe("改件发现页 · 多品类快照与竞态（Batch 02B）", () => {
  test("v1/v2 快照迁移：品类迁移为数组、排序分别迁移为 latest / 保留", async ({ page, request }) => {
    const machine = await pbRows(request, { filter: `status="published" && category="${CAT.machine}"` });
    const items = machine.map((row) => ({
      id: String(row.id),
      title: row.title ?? "",
      effectPhotos: [],
      authorId: "e2e",
      license: "online",
      kitIds: [],
    }));
    const v1 = { kind: "all", category: CAT.machine, keyword: "", items, total: 7, page: 1, scroll: 0 };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, raw]) => window.sessionStorage.setItem(key, raw),
      [V1_KEY, JSON.stringify(v1)] as [string, string]
    );
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(".lm-discovery__sort").getByRole("button", { name: "最新", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.locator(".lm-note")).toHaveCount(7);
    await expect(filterOpenButton(page)).toHaveAccessibleName("筛选，" + CAT.machine);

    // v2：sort 保留（hot），单品类迁移为数组
    /* 注意：reload 的卸载回调会把当前返回态写成 v3；init script 必须在应用读取前
       清掉 v3 再放 v2，否则 v3 优先、这条用例测不到 v2 迁移。 */
    const v2 = { ...v1, sort: "hot" };
    await page.addInitScript(
      ([key, raw]) => {
        window.sessionStorage.removeItem("lemo.modparts.discovery.v3");
        window.sessionStorage.removeItem("lemo.modparts.discovery.v1");
        window.sessionStorage.setItem(key, raw);
      },
      [V2_KEY, JSON.stringify(v2)] as [string, string]
    );
    await page.reload();
    await waitFirstPaint(page);
    await expect(page.locator(".lm-discovery__sort").getByRole("button", { name: "热门", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.locator(".lm-note")).toHaveCount(7);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("1");
  });

  test("v3 快照含失效品类 → 整份作废：按当前条件重拉第 1 页，不从旧页续翻", async ({ page, request }) => {
    const machine = await pbRows(request, { filter: `status="published" && category="${CAT.machine}"` });
    /* 快照声称"机娘 ∩ 已下线品类"已翻到第 2 页：丢弃失效品类后条件会变成"仅机娘"，
       继续用这份分页 = 把旧条件的 7 件当成新条件的结果（跨筛选条件混合分页）。 */
    const poisoned = {
      kind: "all",
      categories: [CAT.machine, "已下线品类"],
      keyword: "",
      sort: "comprehensive",
      items: machine.map((row) => ({
        id: String(row.id),
        title: row.title ?? "",
        effectPhotos: [],
        authorId: "e2e",
        license: "online",
        kitIds: [],
      })),
      total: machine.length,
      page: 2,
      totalPages: 3,
      scroll: 0,
    };

    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(req.url());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, raw]) => window.sessionStorage.setItem(key, raw),
      [V3_KEY, JSON.stringify(poisoned)] as [string, string]
    );
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 不恢复快照：默认条件第 1 页 24 件，已生效品类为 0
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE, { timeout: 20_000 });
    await expect(page.locator(".lm-discovery__cat")).toHaveCount(0);
    expect(requests.length, "作废后必须真的重新查询").toBeGreaterThanOrEqual(1);
    expect(new URL(requests[0]).searchParams.get("page")).toBe("1");
    expect(new URL(requests[0]).searchParams.get("filter")).not.toContain(CAT.machine);

    // 继续翻页按"全部作品"的总数走，而不是快照里的 7 件 / 3 页
    const more = page.getByRole("button", { name: /^加载更多（/ });
    await expect(more).toContainText(`/${state.partsTotal}`);
    await more.click();
    await expect(page.locator(".lm-note")).toHaveCount(state.partsTotal, { timeout: 20_000 });
  });

  test("v3 返回恢复：多品类 + 排序 + 滚动位 + 可继续翻页", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectCategories(page, [CAT.machine, CAT.mecha]);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    await page.getByRole("button", { name: /^加载更多（/ }).click();
    await expect(page.locator(".lm-note")).toHaveCount(35, { timeout: 20_000 });
    const full = await cardIds(page);

    const card = page.locator(".lm-note").nth(3);
    await card.scrollIntoViewIfNeeded();
    const frozenAt = await page.evaluate(() => window.scrollY);
    await card.click();
    await expect(page).toHaveURL(/\/mod-parts\/[^/]+$/, { timeout: 20_000 });
    await expect(page.locator("h1.lm-title")).toBeVisible();
    await page.goBack({ waitUntil: "load" });
    await waitFirstPaint(page);

    await expect(page.locator(".lm-note")).toHaveCount(35);
    expect(await cardIds(page)).toEqual(full);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");
    await expect(page.locator(".lm-discovery__filter-open")).toHaveAccessibleName(/筛选，[^、]+、[^、]+$/);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBeGreaterThanOrEqual(
      Math.max(0, frozenAt - 4)
    );
    // 已到最后一页：没有加载更多
    await expect(page.getByRole("button", { name: /^加载更多（/ })).toHaveCount(0);
    // 快照键应为 v3
    const stored = await page.evaluate(() => window.sessionStorage.getItem("lemo.modparts.discovery.v3"));
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored as string).categories).toEqual([CAT.mecha, CAT.machine].sort());
  });

  test("快切品类：迟到的旧请求不得覆盖新结果", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 挂住「机娘」这次请求，随后立刻切到「手办」
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        const filter = decodeURIComponent(new URL(route.request().url()).searchParams.get("filter") ?? "");
        if (!held && filter.includes(CAT.machine) && !filter.includes(CAT.figure)) {
          held = true;
          await gate;
        }
        await route.fallback();
      }
    );

    await openFilter(page);
    await toggleInSheet(page, CAT.machine);
    await confirmFilter(page);
    await expect.poll(() => held).toBe(true);

    await openFilter(page);
    await toggleInSheet(page, CAT.machine);
    await toggleInSheet(page, CAT.figure);
    await confirmFilter(page);
    const figureIds = idsOf(
      await pbRows(page.request, {
        filter: `status="published" && category="${CAT.figure}"`,
        sort: SORT.comprehensive,
      })
    );
    await expect.poll(() => cardIds(page)).toEqual(figureIds);

    // 放行迟到的"机娘"请求：必须被归属校验丢弃
    release();
    await page.waitForTimeout(500);
    expect(await cardIds(page)).toEqual(figureIds);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("1");
  });

  test("筛选失败：保留旧列表 + 明确的'上一次成功结果'提示 + 重试恢复", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await applyPartFilters(page, CAT.machine);
    await expect(page.locator(".lm-note")).toHaveCount(7, { timeout: 20_000 });
    const before = await cardIds(page);

    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        if (fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入筛选失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );
    await applyPartFilters(page, CAT.figure);
    await expect(page.locator(".lm-discovery__error")).toContainText("改件加载失败", { timeout: 20_000 });
    await expect(page.locator(".lm-discovery__stale--error")).toContainText("当前展示的是上一次成功的结果");
    await expect(page.locator(".lm-note")).toHaveCount(7);
    expect(await cardIds(page)).toEqual(before);

    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
    await expect(page.locator(".lm-discovery__stale--error")).toHaveCount(0);
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");
  });

  test("设计师 Tab 无作品筛选控件；全程零 GLB", async ({ page }) => {
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(filterOpenButton(page)).toBeVisible();

    await applyPartFilters(page, "设计师");
    await expect(page.locator(".lm-discovery__designer").first()).toBeVisible({ timeout: 20_000 });
    await expect(filterOpenButton(page)).toHaveCount(0);
    await expect(page.locator(".lm-discovery__cat")).toHaveCount(0);
    await expect(page.locator(".lm-filter-sheet")).toHaveCount(0);

    await page.getByRole("button", { name: "返回作品" }).click();
    await expect(filterOpenButton(page)).toBeVisible();
    expect(glb, `列表不应请求 GLB：${glb.slice(0, 3).join(", ")}`).toEqual([]);
  });
});
