/**
 * 设计师索引（真实 UI + 真实 PB）：
 *   1) 服务端分页：首屏 20 条 → 加载更多到全量；
 *   2) 旧查询隔离：旧关键词的响应迟到，不能覆盖新关键词的结果（代次 + 归属双校验）；
 *   3) 首屏失败：错误态可重试，重试后恢复列表。
 *
 * 竞态控制是"网络闸门 + 帧结算"，不是固定 sleep：route.fetch() 先取到真实响应，
 * 由测试在确认新结果已渲染后放行旧响应，再等两帧检查没有闪回。
 */
import { expect, test } from "../support/fixtures";
import { settleFrames, state } from "../support/helpers";
import { fetchFromPb, pbRouteMatcher } from "../support/pb-route";

const DESIGNERS_QUERY = pbRouteMatcher("/api/lemo/designers/query");

test.describe("设计师索引", () => {
  test("分页：首屏一页 → 加载更多到全量", async ({ page }) => {
    await page.goto("/designers");
    const entries = page.locator(".lm-designers__entry");
    await expect(entries).toHaveCount(state.designers.pageSize);
    const more = page.getByRole("button", {
      name: `加载更多（${state.designers.pageSize}/${state.designers.total}）`,
    });
    await expect(more).toBeVisible();
    await more.click();
    await expect(entries).toHaveCount(state.designers.total);
    await expect(page.getByRole("button", { name: /加载更多/ })).toHaveCount(0);
  });

  test("旧查询迟到：不得覆盖新关键词结果", async ({ page }) => {
    await page.goto("/designers");
    await expect(page.locator(".lm-designers__entry").first()).toBeVisible();

    let releaseOld!: () => void;
    const oldGate = new Promise<void>((resolve) => { releaseOld = resolve; });
    let markFetched!: () => void;
    const oldFetched = new Promise<void>((resolve) => { markFetched = resolve; });
    let markDelivered!: () => void;
    const oldDelivered = new Promise<void>((resolve) => { markDelivered = resolve; });
    let held = false;

    await page.route(DESIGNERS_QUERY, async (route) => {
      const payload = route.request().postDataJSON() as { keyword?: string } | null;
      if (!held && payload?.keyword === "旧世代") {
        held = true;
        const response = await fetchFromPb(route);
        const text = await response.text();
        // 证明闸门扣住的是一份"真的带旧设计师"的响应——否则本用例即使通过也是空转
        expect(text).toContain(state.accounts.raceOld.name);
        markFetched();
        await oldGate;
        await route.fulfill({ status: response.status(), contentType: "application/json", body: text });
        markDelivered();
        return;
      }
      await route.fallback();
    });

    const search = page.getByPlaceholder("搜索设计师、工作室");
    await search.fill("旧世代");
    await oldFetched;
    await search.fill("新星");

    const fresh = page.locator(".lm-designers__entry", { hasText: state.accounts.raceNew.name });
    await expect(fresh).toBeVisible();

    // 记录放行后任何一次"旧结果出现在列表里"的渲染，而不是只做一次瞬时断言
    await page.evaluate(() => {
      const w = window as unknown as { __staleFlash: number };
      w.__staleFlash = 0;
      const root = document.querySelector(".lm-designers");
      if (!root) throw new Error("设计师列表容器不存在");
      const record = () => {
        const stale = [...document.querySelectorAll(".lm-designers__entry")]
          .some((el) => el.textContent?.includes("旧世代工作室"));
        if (stale) w.__staleFlash += 1;
      };
      new MutationObserver(record).observe(root, { childList: true, subtree: true });
    });

    releaseOld();
    await oldDelivered;
    await settleFrames(page);

    expect(await page.evaluate(() => (window as unknown as { __staleFlash: number }).__staleFlash)).toBe(0);
    await expect(fresh).toBeVisible();
    await expect(page.locator(".lm-designers__entry", { hasText: state.accounts.raceOld.name })).toHaveCount(0);
  });

  test("首屏失败 → 重试恢复列表", async ({ page }) => {
    let failed = false;
    await page.route(DESIGNERS_QUERY, async (route) => {
      if (!failed) {
        failed = true;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "E2E 注入失败" }),
        });
        return;
      }
      await route.fallback();
    });

    await page.goto("/designers");
    const error = page.locator(".lm-designers__error");
    await expect(error).toContainText("设计师加载失败，请重试");
    await error.getByRole("button", { name: "重试" }).click();
    await expect(page.locator(".lm-designers__entry").first()).toBeVisible();
    await expect(page.locator(".lm-designers__error")).toHaveCount(0);
  });
});
