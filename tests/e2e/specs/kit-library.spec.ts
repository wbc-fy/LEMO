import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("条码定位商品，区分同机体其他版本，入柜后刷新保留", async ({ page }) => {
  await loginAs(page, state.accounts.bob);
  await page.goto("/kits");
  await page.getByLabel("搜索模型资料").fill("4549660048831");
  await expect(page.locator(".lm-library-card")).toHaveCount(1);
  await page.locator(".lm-library-card").click();
  await expect(page.getByRole("heading", { name: "MG 自由高达 Ver.2.0" })).toBeVisible();
  await expect(page.locator(".lm-library-grid .lm-library-card")).toHaveCount(2);
  await page.getByRole("button", { name: "加入展柜" }).click();
  await expect(page.locator("#item-name")).toHaveValue("MG 自由高达 Ver.2.0");
  await page.getByRole("button", { name: "保存入库" }).click();
  await expect(page.getByText("已保存，查看展柜", {exact:false})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button",{name:"再入一盒"})).toBeVisible();
  await page.getByText("分享作品",{exact:true}).click();
  await expect(page.locator(".lm-kit-trigger")).toContainText("MG 自由高达 Ver.2.0");
});
