import { showPartTools } from "../support/partFilters";
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("机体库服务端分页与组合筛选", async ({ page }) => {
  await page.goto("/mod-parts");
  await showPartTools(page);
  await page.locator(".lm-kit-trigger button").first().click();
  const panel = page.locator(".lm-kit-panel");
  await panel.getByLabel("搜索机体").fill("样机");
  await expect(panel.locator(".lm-kit-results > button[aria-pressed]")).toHaveCount(30);
  // 防止回退到浏览器默认按钮的灰底和凸起边框。
  await expect(panel.getByRole("button", { name: "全部机体" })).toHaveCSS("border-top-width", "0px");
  await expect(panel.locator(".lm-kit-result").first()).toHaveCSS("border-top-width", "0px");
  await page.mouse.move(0, 0);
  await expect(panel.locator(".lm-kit-result").first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await panel.getByText("加载更多", { exact: true }).click();
  await expect(panel.getByText("样机 31")).toBeVisible();
  await panel.getByLabel("搜索机体").fill("MG样机");
  await panel.getByLabel("搜索机体").fill("RG样机 alias-31");
  await panel.getByRole("button", { name: "筛选条件" }).click();
  await panel.getByLabel("品牌").fill("工坊");
  await panel.getByRole("button",{name:"等级，不限"}).click();
  await page.getByRole("menuitemradio",{name:"RG",exact:true}).click();
  await panel.getByLabel("比例").fill("1/144");
  await expect(panel.getByText("共 1 款")).toBeVisible();
  await panel.getByText("样机 31").click();
  await expect(page).toHaveURL(/kit=.+/);
  await expect(page.locator(".lm-kit-trigger")).toContainText("样机 31");
  await page.locator(".lm-kit-trigger button").first().click();
  await panel.getByText("最近使用").click();
  await expect(panel.getByText("样机 31")).toBeVisible();
});

test("投稿跨搜索多选，关闭时放弃未确认改动", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  await page.goto("/publish/mod-part");
  const trigger = page.locator(".lm-kit-trigger button").first();
  await trigger.click();
  const panel = page.locator(".lm-kit-panel");
  for (const name of ["样机 01", "样机 31"]) {
    await panel.getByLabel("搜索机体").fill(name);
    await expect(panel.getByText("共 1 款")).toBeVisible();
    await panel.getByText(name).click();
  }
  await panel.getByText("确认选择（2）").click();
  await expect(trigger).toContainText("已选 2 款");
  await trigger.click();
  await panel.getByText("清空已选").click();
  await page.keyboard.press("Escape");
  await expect(trigger).toContainText("已选 2 款");
});

test("改件投稿混选产品线和单款，取消修改保留原范围", async ({ page }) => {
  await loginAs(page, state.accounts.alice);
  await page.goto("/publish/mod-part");
  const trigger = page.locator(".lm-kit-trigger button").first();
  const panel = page.locator(".lm-kit-panel");
  await trigger.click();
  await panel.getByRole("button", { name: "产品线", exact: true }).click();
  await panel.getByText("女神装置 全系", { exact: true }).click();
  await panel.getByRole("button", { name: "机体", exact: true }).click();
  await panel.getByLabel("搜索机体").fill("样机 01");
  await panel.getByText("样机 01", { exact: true }).click();
  await panel.getByText("确认选择（2）").click();
  await expect(trigger).toContainText("女神装置 全系 等 2 项");
  await trigger.click();
  await panel.getByRole("button", { name: "已选", exact: true }).click();
  await expect(panel.locator(".lm-kit-result[aria-pressed=true]")).toHaveCount(2);
  await panel.getByText("清空已选").click();
  await page.keyboard.press("Escape");
  await expect(trigger).toContainText("女神装置 全系 等 2 项");
});
