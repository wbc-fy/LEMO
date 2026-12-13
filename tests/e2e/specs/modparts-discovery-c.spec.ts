/**
 * 改件发现页 · Batch 02C 体验收尾 E2E
 *
 * 覆盖任务书 P0/P1：
 *  1) 角标降噪：只有 canPreviewModPart 通过的 3D 作品有「3D 体验」；图文作品无类型角标；
 *     加工中模型（ticket 路径、pieces=0、无 processedKey）不得误标；多图角标只在 >1 时出现。
 *  2) 360px：零横向溢出，左右角标不重叠、不越出封面。
 *  3) 图片加载失败：回落淡染占位（无破图），封面比例不变。
 *  4) 搜索历史：只记录明确提交（回车），去重/置顶、单条删除、全部清除、点击复用、
 *     首次打开不自动弹面板、存储损坏按空历史处理、不上传服务端。
 *  5) 排序偏好：跨会话恢复、首屏只发一次查询、返回快照优先于本地偏好且不改写偏好、
 *     非法偏好回落综合。
 *  6) 筛选 + 排序 + 搜索组合仍走服务端；快速切换后迟到响应不污染；弱网错误可重试；
 *     全程零 GLB 请求。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../support/fixtures";
import { state } from "../support/helpers";

const PAGE = "/mod-parts";
const LIST = "/api/collections/mod_parts/records";
const PER_PAGE = 24;
const PREF_KEY = "lemo.modparts.sort.v1";
const HISTORY_KEY = "lemo.modparts.search.history.v1";
const V3_KEY = "lemo.modparts.discovery.v3";
const SORT = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
} as const;
/* 与 Batch 01/02B 共用同一个 evidence 目录：CI 的 artifact 步骤只上传
   `e2e-artifacts/modparts-evidence/`，02C 用 `c-` 前缀区分，不新增 artifact 配置。 */
const EVIDENCE_DIR = join(process.env.E2E_REPO_ROOT || process.cwd(), "e2e-artifacts", "modparts-evidence");

async function waitFirstPaint(page: import("@playwright/test").Page) {
  await expect(page.locator(".lm-note, .lm-empty, .lm-discovery__error").first()).toBeVisible({ timeout: 20_000 });
}

function sortButton(page: import("@playwright/test").Page, name: "综合" | "最新" | "热门") {
  return page.locator(".lm-discovery__sort").getByRole("button", { name, exact: true });
}

async function selectSort(page: import("@playwright/test").Page, name: "综合" | "最新" | "热门", sortExpr: string) {
  const response = page.waitForResponse((res) => {
    if (!res.url().includes(LIST)) return false;
    return new URL(res.url()).searchParams.get("sort") === sortExpr;
  });
  await sortButton(page, name).click();
  await response;
  await expect(sortButton(page, name)).toHaveAttribute("aria-pressed", "true");
}

function cardByTitle(page: import("@playwright/test").Page, title: string) {
  return page.locator(`.lm-note[aria-label*="${title}"]`);
}

async function cardIds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.locator(".lm-note").evaluateAll((els) =>
    els.map((el) => (el.getAttribute("href") || "").split("/").pop() || "")
  );
}

async function storedHistory(page: import("@playwright/test").Page) {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as string[];
    } catch {
      return "BROKEN";
    }
  }, HISTORY_KEY);
}

/** 让搜索框重新获得焦点并稳定展开历史面板（已聚焦时先 blur，否则不会再触发 focus 事件；
 *  关键词不清空时面板按设计不显示，所以这里同时清空输入） */
async function showHistoryPanel(page: import("@playwright/test").Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(".lm-search__input").fill("");
  await expect(page.locator(".lm-discovery__history")).toBeVisible();
}

/** PB 直读基准（匿名可读已发布行） */
async function pbRows(
  request: import("@playwright/test").APIRequestContext,
  opts: { filter?: string; sort?: string; perPage?: number } = {}
): Promise<{ id: string }[]> {
  const url = new URL(LIST, process.env.E2E_PB_URL ?? "http://127.0.0.1:18090");
  url.searchParams.set("perPage", String(opts.perPage ?? 100));
  url.searchParams.set("filter", opts.filter ?? 'status="published"');
  url.searchParams.set("fields", "id");
  if (opts.sort) url.searchParams.set("sort", opts.sort);
  const res = await request.get(url.toString());
  expect(res.ok(), `PB 直读失败：${res.status()} ${await res.text()}`).toBeTruthy();
  return ((await res.json()) as { items?: { id: string }[] }).items ?? [];
}

test.describe("改件发现页 · 角标降噪（Batch 02C）", () => {
  test("3D 角标只给可预览作品；图文不显示类型角标；加工中不误标", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    // 三个 02C 夹具是最新创建的：切「最新」后必在首屏
    await selectSort(page, "最新", SORT.latest);

    const preview3d = cardByTitle(page, state.parts.previewable3d.title);
    const processing = cardByTitle(page, state.parts.processing3d.title);
    const photo = cardByTitle(page, state.parts.photoMulti.title);
    await expect(preview3d).toBeVisible();
    await expect(processing).toBeVisible();
    await expect(photo).toBeVisible();

    // 可预览 3D：轻量「3D 体验」+ 多图数量
    await expect(preview3d.locator(".lm-note__kind")).toHaveText("3D 体验");
    await expect(preview3d.locator(".lm-corner-badge--right")).toHaveText("2 图");
    // 图文：没有类型角标，但 aria-label 仍带类型语义（读屏可用）
    await expect(photo.locator(".lm-note__kind")).toHaveCount(0);
    await expect(photo.locator(".lm-corner-badge--right")).toHaveText("3 图");
    await expect(photo).toHaveAttribute("aria-label", /（图文展示）$/);
    // 加工中的模型（ticket 路径 + pieces=0）：不得标成 3D
    await expect(processing.locator(".lm-note__kind")).toHaveCount(0);
    await expect(processing.locator(".lm-corner-badge")).toHaveCount(0);

    // 服务端同一判据：3D 档 2 件（可预览 + 加工完成但键仍是 ticket）；图文档不含加工中作品
    await page.getByRole("tab", { name: "3D 体验" }).click();
    await expect(page.locator(".lm-note")).toHaveCount(2, { timeout: 20_000 });
    await expect(page.locator(".lm-note .lm-note__kind")).toHaveCount(2);
    // 加工完成但保留 ticket 路径的作品，靠列表投影的 processedKey 才判得对
    await expect(cardByTitle(page, state.parts.processed3d.title).locator(".lm-note__kind")).toHaveText("3D 体验");
    await page.getByRole("tab", { name: "图文展示" }).click();
    await expect(page.locator(".lm-note").first()).toBeVisible({ timeout: 20_000 });
    await expect(cardByTitle(page, state.parts.processing3d.title)).toHaveCount(0);
    await expect(cardByTitle(page, state.parts.previewable3d.title)).toHaveCount(0);
    await expect(cardByTitle(page, state.parts.processed3d.title)).toHaveCount(0);
  });

  test("360px：零横向溢出，左右角标不重叠、不越出封面", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "最新", SORT.latest);
    /* 排序切换会触发新列表请求：必须等新投影（含 2 图角标）真正渲染后再量几何，
       否则会量到切换中的旧快照（旧投影没有多图角标），造成非确定性失败。 */
    await expect(cardByTitle(page, state.parts.previewable3d.title).locator(".lm-note__kind")).toHaveText("3D 体验");
    await expect(cardByTitle(page, state.parts.previewable3d.title).locator(".lm-corner-badge--right")).toHaveText("2 图");

    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(overflow.doc, "documentElement 不得横向溢出").toBeLessThanOrEqual(overflow.inner);
    expect(overflow.body, "body 不得横向溢出").toBeLessThanOrEqual(overflow.inner);

    const geom = await page.evaluate((title) => {
      const card = document.querySelector(`.lm-note[aria-label*="${title}"]`) as HTMLElement | null;
      if (!card) return null;
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const badges = [...card.querySelectorAll(".lm-corner-badge")] as HTMLElement[];
      const leftBadge = badges.find((b) => !b.classList.contains("lm-corner-badge--right"));
      const rightBadge = badges.find((b) => b.classList.contains("lm-corner-badge--right"));
      return {
        card: rect(card),
        cover: rect(card.querySelector(".lm-cover") as HTMLElement),
        left: leftBadge ? rect(leftBadge) : null,
        right: rightBadge ? rect(rightBadge) : null,
      };
    }, state.parts.previewable3d.title);

    expect(geom, "首屏应出现 3D 夹具卡").not.toBeNull();
    expect(geom!.left && geom!.right, "该卡应同时有 3D 与多图两个角标").toBeTruthy();
    // 两个角标必须完全落在封面内，且互不重叠（至少留 2px 缝）
    expect(geom!.left!.left).toBeGreaterThanOrEqual(geom!.cover.left - 0.5);
    expect(geom!.right!.right).toBeLessThanOrEqual(geom!.cover.right + 0.5);
    expect(geom!.left!.right, "左右角标不得重叠").toBeLessThanOrEqual(geom!.right!.left - 2);
    // 卡片本身也不越出视口
    expect(geom!.card.left).toBeGreaterThanOrEqual(0);
    expect(geom!.card.right).toBeLessThanOrEqual(overflow.inner + 0.5);
  });

  test("图片加载失败：回落占位、无破图、封面比例不变", async ({ page }) => {
    await page.route("**/api/files/**", (route) => route.abort());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(page.locator(".lm-note").first()).toBeVisible();

    // 所有封面 img 都已被 onError 移除（不留下浏览器破图图标）
    await expect(page.locator(".lm-note .lm-cover img")).toHaveCount(0, { timeout: 20_000 });
    const cover = page.locator(".lm-note .lm-cover").first();
    const background = await cover.evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(background, "失败后应保留淡染渐变占位").toContain("gradient");
    const box = (await cover.boundingBox())!;
    expect(box.width / box.height, "占位不改变 4:5 封面比例").toBeCloseTo(4 / 5, 2);
    // 版式不塌：标题与作者行仍在
    await expect(page.locator(".lm-note .lm-note__title").first()).toBeVisible();
    await expect(page.locator(".lm-note .lm-note__author").first()).toBeVisible();
  });
});

test.describe("改件发现页 · 本地搜索历史（Batch 02C）", () => {
  test("只记录明确提交：去重置顶、点击复用、单条删除、全部清除", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    // 首次打开（未聚焦）不得弹历史面板
    await expect(page.locator(".lm-discovery__history")).toHaveCount(0);
    expect(await storedHistory(page)).toBeNull();

    const input = page.locator(".lm-search__input");
    // 只输入不提交：不记录
    await input.fill("E2E 3D");
    await page.waitForTimeout(400);
    expect(await storedHistory(page)).toBeNull();

    // 回车 = 明确提交 → 记录
    await input.press("Enter");
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 3D"]);
    // 再来一条：新词置顶
    await input.fill("E2E 多图");
    await input.press("Enter");
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 多图", "E2E 3D"]);
    // 重复词：去重并置顶
    await input.fill("E2E 3D");
    await input.press("Enter");
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 3D", "E2E 多图"]);

    // 清空输入 → 历史面板展开，点历史复用搜索机制
    await page.getByRole("button", { name: "清空搜索" }).click();
    await expect(page.locator(".lm-discovery__history")).toBeVisible();
    await expect(page.locator(".lm-discovery__history-term")).toHaveCount(2);
    await page.locator(".lm-discovery__history-term", { hasText: "E2E 多图" }).click();
    await expect(input).toHaveValue("E2E 多图");
    await expect(page.locator(".lm-discovery__history")).toHaveCount(0);
    await expect(cardByTitle(page, state.parts.photoMulti.title)).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 多图", "E2E 3D"]);

    // 单条删除
    await showHistoryPanel(page);
    await page.getByRole("button", { name: "删除搜索历史：E2E 多图" }).click();
    await expect(page.locator(".lm-discovery__history-term")).toHaveCount(1);
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 3D"]);

    // 全部清除（清除后不再显示空面板）
    await page.getByRole("button", { name: "清除历史" }).click();
    await expect(page.locator(".lm-discovery__history")).toHaveCount(0);
    expect(await storedHistory(page)).toBeNull();
  });

  test("存储损坏按空历史处理；搜索历史不进任何网络请求", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "{{{ 不是 JSON");
    }, HISTORY_KEY);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 坏数据 → 空历史 → 不渲染空面板；页面照常可用
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    await page.locator(".lm-search__input").click();
    await expect(page.locator(".lm-discovery__history")).toHaveCount(0);

    // 仍可提交并记录（覆盖损坏值）
    await page.locator(".lm-search__input").fill("E2E 3D");
    await page.locator(".lm-search__input").press("Enter");
    await expect.poll(() => storedHistory(page)).toEqual(["E2E 3D"]);
    // 历史只留在本机：没有任何请求把历史词带去服务端（搜索词本身除外）
    const leaked = requests.filter((url) => url.includes("search.history") || url.includes(HISTORY_KEY));
    expect(leaked, `历史不得上传：${leaked.join(", ")}`).toEqual([]);
  });

  test("弱网：搜索失败给错误态与重试，恢复后结果正确", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    let fail = 1;
    await page.route(
      (url) => url.pathname.endsWith(LIST),
      async (route) => {
        if (fail > 0) {
          fail -= 1;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ code: 500, message: "E2E 注入搜索失败" }),
          });
          return;
        }
        await route.fallback();
      }
    );

    await page.locator(".lm-search__input").fill("E2E 3D");
    await expect(page.locator(".lm-discovery__error")).toContainText("改件加载失败", { timeout: 20_000 });
    // 旧列表仍在，并明确说明是上一次成功结果（不是伪装成"没有结果"）
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
    await expect(page.locator(".lm-discovery__stale--error")).toContainText("当前展示的是上一次成功的结果");

    await page.locator(".lm-discovery__error").getByRole("button", { name: "重试" }).click();
    await expect(cardByTitle(page, state.parts.previewable3d.title)).toBeVisible({ timeout: 20_000 });
    // "E2E 3D" 命中两件（可预览 + 加工完成）
    await expect(page.locator(".lm-note")).toHaveCount(2);
    await expect(cardByTitle(page, state.parts.processed3d.title)).toBeVisible();
    await expect(page.locator(".lm-discovery__error")).toHaveCount(0);
  });
});

test.describe("改件发现页 · 排序偏好（Batch 02C）", () => {
  test("跨会话恢复 + 首屏只发一次查询", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(sortButton(page, "综合")).toHaveAttribute("aria-pressed", "true");

    await selectSort(page, "最新", SORT.latest);
    await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), PREF_KEY)).toBe("latest");

    // 模拟"新会话"：下一个文档不恢复返回快照（sessionStorage 在 pagehide 时会被重新写入，
    // 所以清空必须放进 init script，在应用读取之前执行），只剩本地偏好
    await page.addInitScript(() => {
      try {
        window.sessionStorage.clear();
      } catch {
        /* 隐私模式：新文档本来也可能没有快照 */
      }
    });
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(req.url());
    });
    await page.reload();
    await waitFirstPaint(page);
    await expect(sortButton(page, "最新")).toHaveAttribute("aria-pressed", "true");
    // 等一拍，确认没有"先按综合查一次、再按偏好查一次"的第二次请求
    await page.waitForTimeout(500);
    expect(requests, `首屏列表请求应只有 1 次：${requests.join("\n")}`).toHaveLength(1);
    expect(new URL(requests[0]).searchParams.get("sort")).toBe(SORT.latest);
  });

  test("返回快照优先于本地偏好，且不改写偏好", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "最新", SORT.latest);
    /* 先等列表真正渲染出卡片，再触发 pagehide：否则快照可能为空（切换中的空态），
       后续 snapshotCount 断言会随机失败。 */
    await expect(page.locator(".lm-note").first()).toBeVisible();

    // 触发快照保存（pagehide 是生产里的真实保存时机）；lastOwned 在响应落地后的 effect 里更新，
    // 可能晚于本次 pagehide，因此反复触发保存（幂等）直到快照反映最新排序，再取快照。
    await expect
      .poll(
        async () => {
          await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
          return page.evaluate((key) => {
            const raw = window.sessionStorage.getItem(key);
            return raw ? ((JSON.parse(raw) as { sort?: string }).sort ?? "") : "";
          }, V3_KEY);
        },
        { timeout: 10_000 }
      )
      .toBe("latest");
    const snapshot = await page.evaluate((key) => {
      const raw = window.sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as Record<string, unknown> & { sort?: string; items?: unknown[] }) : null;
    }, V3_KEY);
    expect(snapshot, "快照应已写入 v3").not.toBeNull();
    expect(snapshot!.sort).toBe("latest");
    const snapshotCount = (snapshot!.items as unknown[] | undefined)?.length ?? 0;
    expect(snapshotCount).toBeGreaterThan(0);

    // 把快照排序改成综合，下一次加载前注入：快照必须压过本地偏好（latest）
    snapshot!.sort = "comprehensive";
    await page.addInitScript(
      ([key, raw]) => {
        try {
          window.sessionStorage.setItem(key, raw);
        } catch {
          /* 隐私模式：本用例依赖注入不可用，断言会自然失败 */
        }
      },
      [V3_KEY, JSON.stringify(snapshot)] as [string, string]
    );
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(req.url());
    });
    await page.reload();
    await waitFirstPaint(page);
    await expect(sortButton(page, "综合")).toHaveAttribute("aria-pressed", "true");
    await expect(sortButton(page, "最新")).toHaveAttribute("aria-pressed", "false");
    // 快照恢复 = 直接复用已加载结果，不重发列表查询
    await page.waitForTimeout(500);
    expect(requests, "快照恢复不应重新请求列表").toHaveLength(0);
    await expect(page.locator(".lm-note")).toHaveCount(snapshotCount);
    // 偏好没有被"恢复快照"覆盖
    expect(await page.evaluate((key) => window.localStorage.getItem(key), PREF_KEY)).toBe("latest");
  });

  test("本地偏好是非法值时回落综合（只存合法枚举）", async ({ page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "-created,id;DROP TABLE mod_parts");
    }, PREF_KEY);
    await page.setViewportSize({ width: 390, height: 844 });
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(req.url());
    });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await expect(sortButton(page, "综合")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(300);
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]).searchParams.get("sort")).toBe(SORT.comprehensive);
  });
});

test.describe("改件发现页 · 组合与收尾（Batch 02C）", () => {
  test("品类 + 关键词 + 排序组合仍走服务端；快切后迟到响应不覆盖", async ({ page }) => {
    const glb: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (/\.glb(\?|$)/i.test(url) || url.includes("/mods/")) glb.push(url);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);

    await page.locator(".lm-discovery__cat", { hasText: "机娘" }).first().click();
    await expect(page.locator(".lm-discovery__applied-chip")).toHaveCount(1);
    await page.locator(".lm-search__input").fill("多品类");
    const expected = await pbRows(page.request, {
      filter: `status="published" && category="机娘" && title~"多品类"`,
      sort: SORT.latest,
    });
    await selectSort(page, "最新", SORT.latest);
    await expect.poll(() => cardIds(page), { timeout: 20_000 }).toEqual(expected.map((row) => String(row.id)));
    expect(expected.length).toBe(7);
    expect(glb, `列表不应请求 GLB：${glb.slice(0, 3).join(", ")}`).toEqual([]);
  });
});

/**
 * 02C 视觉证据：移动/桌面首屏、筛选态、搜索历史态、无结果态、3D+图文混合态，
 * 以及 360/768/1440 的零溢出与角标几何指标。只在 E2E_EVIDENCE=1 时跑。
 */
test.describe("改件发现页 · 旧快照与 processedKey 兼容（Batch 02C 合并前收尾）", () => {
  test("旧投影快照（缺 processedKey）不复用列表：按同一条件重拉第 1 页并恢复 3D 标识", async ({ page }) => {
    /* 旧列表投影没有 processedKey：快照里 ticket 路径 + pieces=0 的行无法判断加工是否完成。
       直接复用会把它当不可预览、长期隐藏「3D 体验」。这里构造一份"已翻到第 2 页"的旧快照，
       期望：筛选/排序条件照常恢复，但列表与分页不恢复、重新拉第 1 页。 */
    const stale = {
      kind: "all",
      categories: [],
      keyword: "",
      sort: "latest",
      items: [
        {
          id: "old_cached_row_1",
          title: "旧缓存行 1",
          effectPhotos: [],
          authorId: "u",
          license: "online",
          kitIds: [],
          glbKey: "e2e/ticket-e2eprocessed/model.glb",
          pieceCount: 0,
          /* 关键：没有 processedKey（旧投影） */
        },
      ],
      total: 45,
      page: 2,
      totalPages: 2,
      scroll: 0,
    };
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes(LIST)) requests.push(req.url());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(
      ([key, raw]) => window.sessionStorage.setItem(key, raw),
      [V3_KEY, JSON.stringify(stale)] as [string, string]
    );
    await page.goto(PAGE);
    await waitFirstPaint(page);

    // 旧缓存行不得出现；重新拉的是第 1 页
    await expect(page.locator('.lm-note[aria-label*="旧缓存行 1"]')).toHaveCount(0);
    await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE, { timeout: 20_000 });
    await expect.poll(() => requests.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
    const first = new URL(requests[0]);
    expect(first.searchParams.get("page")).toBe("1");
    // 条件仍按快照恢复（latest），只是数据重新取
    expect(first.searchParams.get("sort")).toBe(SORT.latest);
    await expect(sortButton(page, "最新")).toHaveAttribute("aria-pressed", "true");

    // 新投影带回 processedKey → 加工完成的 ticket 作品重新正确显示「3D 体验」
    const freshProcessed = cardByTitle(page, state.parts.processed3d.title);
    await expect(freshProcessed).toBeVisible();
    await expect(freshProcessed.locator(".lm-note__kind")).toHaveText("3D 体验");
  });
});

test.describe("改件发现页 · 02C 视觉证据", () => {
  test.skip(!process.env.E2E_EVIDENCE, "仅在 E2E_EVIDENCE=1 时采集证据");

  test("六档首屏 + 五种状态截图 + 指标", async ({ page }) => {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const rows: Record<string, unknown>[] = [];
    await page.addInitScript(() => {
      try {
        window.sessionStorage.clear();
      } catch {
        /* 隐私模式 */
      }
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
      await page.goto(PAGE);
      await waitFirstPaint(page);
      await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
      const overflow = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(overflow.doc, `${vp.name}px 零横向溢出`).toBeLessThanOrEqual(overflow.inner);
      await page.screenshot({ path: join(EVIDENCE_DIR, `c-${vp.name}-first.png`) });
      rows.push({ viewport: vp.name, scrollWidth: overflow.doc, innerWidth: overflow.inner });
    }

    // 移动/桌面完整首屏（含底部导航与首屏卡片）
    for (const vp of [{ name: "390", width: 390, height: 844 }, { name: "1280", width: 1280, height: 900 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(PAGE);
      await waitFirstPaint(page);
      await expect(page.locator(".lm-note")).toHaveCount(PER_PAGE);
      await page.screenshot({ path: join(EVIDENCE_DIR, `c-${vp.name}-home.png`) });
    }

    // 3D + 图文混合：按最新排序，最新三件正是 3D/加工中/多图图文
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await selectSort(page, "最新", SORT.latest);
    await expect(cardByTitle(page, state.parts.previewable3d.title)).toBeVisible();
    await page.screenshot({ path: join(EVIDENCE_DIR, "c-390-mixed-3d-photo.png") });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: join(EVIDENCE_DIR, "c-1280-mixed-3d-photo.png") });

    // 已筛选状态：机娘 + 手办（同一行胶囊即生效条件，可单独移除）
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await page.locator(".lm-discovery__cat", { hasText: "机娘" }).first().click();
    await expect(page.locator(".lm-discovery__applied-chip")).toHaveCount(1);
    await page.locator(".lm-discovery__cat", { hasText: "手办/雕像" }).first().click();
    await expect(page.locator(".lm-discovery__applied-chip")).toHaveCount(2);
    await expect(page.locator(".lm-note")).toHaveCount(13, { timeout: 20_000 });
    await page.screenshot({ path: join(EVIDENCE_DIR, "c-390-filtered.png") });
    await expect(page.locator(".lm-discovery__filter-count")).toHaveText("2");

    // 搜索历史态：两条历史，输入框为空并聚焦
    await page.evaluate((key) => window.localStorage.setItem(key, JSON.stringify(["E2E 3D", "多品类"])), HISTORY_KEY);
    await page.goto(PAGE);
    await waitFirstPaint(page);
    await page.locator(".lm-search__input").click();
    await expect(page.locator(".lm-discovery__history")).toBeVisible();
    const historyMetrics = await page.evaluate(() => ({
      terms: [...document.querySelectorAll(".lm-discovery__history-term")].map((el) => ({
        text: (el.textContent || "").trim(),
        height: Math.round(el.getBoundingClientRect().height),
      })),
      removeHeight: Math.round(document.querySelector(".lm-discovery__history-remove")?.getBoundingClientRect().height ?? 0),
    }));
    expect(historyMetrics.terms.map((t) => t.height).every((h) => h >= 44)).toBe(true);
    expect(historyMetrics.removeHeight).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: join(EVIDENCE_DIR, "c-390-history.png") });

    // 无结果态：明确空态 + 快速清除筛选
    await page.locator(".lm-search__input").fill("不存在的改件关键词 ZZZZ");
    await expect(page.locator(".lm-empty__text")).toContainText("没有符合条件的改件", { timeout: 20_000 });
    await expect(page.getByRole("button", { name: "清除筛选" })).toBeVisible();
    await page.screenshot({ path: join(EVIDENCE_DIR, "c-390-empty.png") });

    writeFileSync(
      join(EVIDENCE_DIR, "c-metrics.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          commit: process.env.GITHUB_SHA || "local",
          note: "02C 证据：六档零横向溢出、五种状态截图、历史项 44px 触控、3D/图文角标规则",
          rows,
          historyMetrics,
        },
        null,
        2
      ),
      "utf8"
    );
    expect(rows).toHaveLength(6);
  });
});
