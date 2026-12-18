import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";
import { fetchFromPb, pbRouteMatcher, PB_ORIGIN } from "../support/pb-route";

async function visit(page: Page, path: string) {
  const chunks: number[] = [];
  page.on("response", r => {
    if (r.url().includes("/_next/static/chunks/") && r.request().resourceType() === "script") chunks.push(r.status());
  });
  await page.goto(path);
  await expect.poll(() => page.evaluate(() => "next" in window)).toBe(true);
  expect(chunks.length).toBeGreaterThan(0);
  expect(new Set(chunks)).toEqual(new Set([200]));
}

for (const width of [390, 1280]) {
  test("全站条码检索直达同一商品版本，查询失败可恢复 " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    const kits = pbRouteMatcher("/api/collections/kits/records");
    await page.route(kits, route => route.fulfill({ status: 503, json: {} }));
    await visit(page, "/search?q=4549660048831");
    const failure = page.getByText("模型档案加载失败", { exact: false });
    await expect(failure).toBeVisible();
    await expect(page.getByText(/没有找到.*相关模型/)).toHaveCount(0);
    await page.unroute(kits);
    await failure.getByRole("button", { name: "重试" }).click();
    const match = page.locator(".lm-search-page__kits a");
    await expect(match).toHaveCount(1);
    await expect(match).toContainText("MG 自由高达 Ver.2.0");
    await expect(match).toHaveAttribute("href", /^\/kits\/[a-zA-Z0-9_-]+$/);
    expect((await match.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator(".lm-connectivity")).toBeHidden();
    await page.getByRole("tab", { name: "模型", exact: true }).click();
    await expect(match).toContainText("MG 自由高达 Ver.2.0");
    await page.screenshot({ path: info.outputPath("search.png"), animations: "disabled" });
    await match.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "MG 自由高达 Ver.2.0" })).toBeVisible();
  });

  test("未标注水口的预拼装不展示精度承诺或空开关 " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await visit(page, "/build/lm01");
    await page.getByRole("tab", { name: "工具" }).click();
    await expect(page.getByText("本版本暂未标注水口位置。")).toBeVisible();
    await expect(page.getByRole("button", { name: /水口标记/ })).toHaveCount(0);
    await page.getByRole("button", { name: "查看数据来源与精度" }).click();
    await expect(page.getByText(/未核对实物板件/)).toBeVisible();
    await expect(page.getByText("已验证数据", { exact: true })).toHaveCount(0);
    await expect(page.getByText("β 测试版数据", { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("source.png"), animations: "disabled" });
  });
}

// 固定来源为版本库中万代、国产模型两批迁移。相似版本验到商品 ID，禁止只比计数。
const known = [
  ["RG 强袭自由", "bandai002211988"], ["MG 自由高达 Ver.2.0", "bandai002316367"],
  ["红莲 Padma", "cnmodel00000001"], ["超限斗神 巴特迩", "cnmodel00000002"],
  ["绛天战甲", "cnmodel00000003"], ["胜利女神 小红帽", "cnmodel00000005"],
  ["突击型锋狼", "cnmodel00000008"], ["标准型锋狼", "cnmodel00000009"],
  ["RG 强自", "bandai002211988"], ["BAKI", "cnmodel00000004"],
  ["HGCE 自由敢达", "bandai002304000"], ["MGEX Strike Freedom", "bandai002583176"],
  ["RG Freedom Gundam", "bandai002143383"], ["强自 MGEX", "bandai002583176"],
  ["PTM-C-005", "cnmodel00000002"], ["HMX2025006", "cnmodel00000004"],
  ["HMX2026002", "cnmodel00000005"], ["2316367", "bandai002316367"],
  ["2211988", "bandai002211988"], ["4549660048831", "bandai002316367"],
  ["4543112851390", "bandai002211988"], ["6976881810684", "cnmodel00000001"],
  ["6976038440412", "cnmodel00000005"], ["ZGMF-X10A RG", "bandai002143383"],
  ["ZGMF-X20A MGEX", "bandai002583176"], ["HGCE ZGMF-X10A", "bandai002304000"],
  ["应龙号 典藏版", "cnmodel00000006"], ["应龙号 通贩版", "cnmodel00000007"],
  ["斯塔格 灰色版", "cnmodel00000011"], ["斯塔格 蓝色版", "cnmodel00000012"],
];

for (let offset = 0; offset < known.length; offset += 10) {
  test(`全站搜索和资料库前 3 款档案一致 · 样本 ${offset + 1}–${offset + 10}`, async ({ page }) => {
    const batch = known.slice(offset, offset + 10);
    const top = new Map<string, string[]>();
    for (const library of [false, true]) {
      await visit(page, library ? "/kits" : "/search");
      if (library) await page.getByRole("button", { name: "页内筛选模型", exact: true }).click();
      const input = library ? page.getByLabel("搜索模型资料") : page.getByPlaceholder("搜索改件、设计师、笔记、模型");
      const links = page.locator(library ? ".lm-library-card .lm-library-open" : ".lm-search-page__kits a");
      for (const [word, id] of batch) {
        await test.step(word, async () => {
          const queried = page.waitForResponse(r => {
            const url = new URL(r.url());
            // 译名与特征词先查公开索引，再按 ID 回读档案。两条路径都要匹配当前搜索词。
            if (url.pathname === "/api/search/kits" && r.request().method() === "POST") {
              return r.request().postDataJSON()?.keyword === word;
            }
            return pbRouteMatcher("/api/collections/kits/records")(url) &&
              !!url.searchParams.get("filter")?.includes(word.split(" ")[0]);
          });
          await input.fill(word);
          expect((await queried).ok()).toBe(true);
          const firstThree = () => links.evaluateAll(nodes => nodes.slice(0, 3).map(a => a.getAttribute("href") || ""));
          await expect.poll(firstThree).toContain("/kits/" + id);
          if (library) expect(await firstThree()).toEqual(top.get(word));
          else top.set(word, await firstThree());
          if (!library && word === "RG 强袭自由") {
            await page.getByRole("tab", { name: "模型", exact: true }).click();
            await expect(links.first()).toHaveAttribute("href", "/kits/" + id);
            await page.getByRole("tab", { name: "综合", exact: true }).click();
          }
        });
      }
    }
  });
}

test("展柜云端删除失败保留详情，重试成功后刷新仍已移除", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  await visit(page, "/cabinet");
  await page.getByRole("button", { name: /^(拍照入柜|入柜)$/ }).first().click();
  await page.locator("#item-name").fill("删除回归样本");
  await page.getByRole("button", { name: "保存入库", exact:true }).click();
  const tile = page.getByRole("button", { name: "藏品 删除回归样本", exact:true });
  await tile.click();
  const item = (url: URL) => url.origin === PB_ORIGIN && /^\/api\/collections\/owned_models\/records\/[^/]+$/.test(url.pathname);
  await page.route(item, route => route.request().method() === "DELETE"
    ? route.fulfill({ status: 503, json: {} }) : route.fallback());
  const remove = async () => {
    await page.getByRole("group", { name: "藏品操作" }).getByRole("button", { name:"删除" }).click();
    await page.getByRole("button", { name: "删除藏品", exact: true }).click();
  };
  await remove();
  await expect(page.getByText("未能确认云端删除，已保留本机记录，请刷新后重试", { exact: true })).toBeVisible();
  await page.unroute(item);
  // 服务端已删但回包丢失。再试需要服务端身份校验，不能只凭空列表提示成功。
  await page.route(item, async route => {
    if (route.request().method() !== "DELETE") return route.fallback();
    const response = await fetchFromPb(route);
    expect(response.ok()).toBe(true);
    await route.abort("failed");
  });
  const lost = page.waitForEvent("requestfailed", req => req.method() === "DELETE" && item(new URL(req.url())));
  await remove();
  await lost;
  await page.unroute(item);
  const verified = page.waitForResponse(r => pbRouteMatcher("/api/collections/users/auth-refresh")(new URL(r.url())));
  await remove();
  expect((await verified).ok()).toBe(true);
  await expect(page.getByText("藏品已删除", {exact:true})).toBeVisible();
  await expect(tile).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("group", { name: "展柜操作" })).toBeVisible();
  await expect(tile).toHaveCount(0);
});
