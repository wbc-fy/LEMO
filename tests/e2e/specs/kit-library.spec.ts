import { applyPartFilters } from "../support/partFilters";
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

test("条码定位商品，区分同机体其他版本，入柜后刷新保留", async ({ page }) => {
  await loginAs(page, state.accounts.bob);
  await page.goto("/kits");
  await page.getByRole("button", { name: "搜索模型", exact: true }).click();
  await page.getByLabel("搜索模型资料").fill("4549660048831");
  await expect(page.locator(".lm-library-card")).toHaveCount(1);
  await expect(page.locator(".lm-library-card")).toContainText("图源 · BANDAI SPIRITS");
  await page.locator(".lm-library-open").click();
  await expect(page.getByRole("link",{name:"图源 · BANDAI SPIRITS ↗"})).toBeVisible();
  await expect(page.getByRole("heading", { name: "MG 自由高达 Ver.2.0" })).toBeVisible();
  await expect(page.locator(".lm-library-grid .lm-library-card")).toHaveCount(2);
  await page.getByRole("button", { name: "加入展柜" }).click();
  await expect(page.locator("#item-name")).toHaveValue("MG 自由高达 Ver.2.0");
  await page.getByRole("button", { name: "保存入库" }).click();
  await expect(page.getByText("已保存，查看展柜", {exact:false})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button",{name:"再入一盒"})).toBeVisible();
  const community = page.getByRole("region", { name: "同款交流" });
  for (const label of ["制作教程", "适配改件", "玩家作品"]) {
    const choice = community.getByRole("button", { name: label });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    if (label === "适配改件") await expect(community.getByRole("link", { name: "去改件市场" })).toHaveAttribute("href", /mod-parts\?kit=/);
  }
  await page.getByText("分享作品",{exact:true}).click();
  await expect(page.locator(".lm-kit-trigger")).toContainText("MG 自由高达 Ver.2.0");
});

test("选择国产模型，条码照片定位拼装版本并清空旧筛选", async ({page}) => {
  await page.goto("/kits");
  await expect(page.locator("select")).toHaveCount(0);
  const grade = page.getByRole("button",{name:"等级，全部等级"});
  await grade.click();
  await expect(page.getByRole("menuitemradio",{name:"全部等级"})).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(grade).toBeFocused();
  await page.getByRole("button",{name:"厂商，全部厂商"}).click();
  await page.getByRole("menuitemradio",{name:"核金重构"}).click();
  await page.getByRole("button",{name:"产品线，全部产品线"}).click();
  await page.getByRole("menuitemradio",{name:"王者荣耀",exact:true}).click();
  await expect(page.locator(".lm-library-card")).toHaveCount(2);
  await page.getByRole("button",{name:"切换到列表"}).click();
  await page.locator(".lm-library-open").first().click();
  await expect(page.locator(".lm-product-title")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button",{name:"产品线，王者荣耀"})).toBeVisible();
  await expect(page.getByRole("button",{name:"切换到图鉴"})).toBeVisible();
  await expect(page.locator(".lm-library-card")).toHaveCount(2);
  await page.getByRole("button",{name:"厂商，核金重构"}).click();
  await page.getByRole("menuitemradio",{name:"和模线",exact:true}).click();
  await page.getByRole("button",{name:"产品线，全部产品线"}).click();
  await expect(page.getByRole("menuitemradio",{name:"超限零点"})).toBeVisible();
  await expect(page.getByRole("menuitemradio",{name:"王者荣耀"})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"厂商，和模线"}).click();
  await page.getByRole("menuitemradio",{name:"核金重构",exact:true}).click();
  await page.getByRole("button",{name:"成品",exact:true}).click();
  await expect(page.locator(".lm-library-card")).toHaveCount(7);
  await expect(page.locator('.lm-library-open[href="/kits/autode76e61a37e"]')).toContainText("碧蓝兔子");
  const png = await page.evaluate(() => {
    // EAN-13 6976038440290，左右各留 12 个模块的静区。
    const bits = "10100010110010001000010101001110111101011011101010101110010111001110010110110011101001110010101";
    const canvas = document.createElement("canvas");
    canvas.width = (bits.length + 24) * 4;
    canvas.height = 200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = "black";
    [...bits].forEach((bit,i) => { if (bit === "1") ctx.fillRect((i+12)*4,10,4,180); });
    return canvas.toDataURL().split(",")[1];
  });
  await page.locator('input[aria-label="选择条码照片"]').setInputFiles({
    name:"baki.png", mimeType:"image/png", buffer:Buffer.from(png,"base64"),
  });
  await expect(page.getByLabel("搜索模型资料")).toHaveValue("6976038440290");
  await expect(page.locator(".lm-library-card")).toHaveCount(1);
  await expect(page.locator(".lm-library-card")).toContainText("图源 · 和模线");
  await page.locator(".lm-library-open").click();
  await expect(page.getByRole("heading",{name:"超限零点 拳击手 巴奇"})).toBeVisible();
  await expect(page.locator(".lm-library-buy a")).toHaveAttribute("href",/yangkeduo\.com\/search_result/);
});

test("授权产品图可选副图、全屏看原图和返回，来源独立于交易", async ({page}) => {
  await page.goto("/kits");
  await page.getByRole("button", { name: "搜索模型", exact: true }).click();
  await page.getByLabel("搜索模型资料").fill("图库测试机甲");
  const cover = page.locator(".lm-library-card img");
  await expect(cover).toHaveAttribute("src",/front_.*thumb=640x0/);
  await expect.poll(() => cover.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await cover.click();
  await expect(page).toHaveURL(/kits\/gallerykit00001$/);
  await expect(page.getByText("图片署名 · 乐模测试")).toBeVisible();
  const image = page.getByRole("button",{name:"查看产品原图"});
  await expect(image.locator("img")).toHaveAttribute("src",/front_.*thumb=1080x0/);
  await page.getByRole("button",{name:"查看第 2 张产品图"}).click();
  await expect(image.locator("img")).toHaveAttribute("src",/back_.*thumb=1080x0/);
  await image.click();
  const dialog = page.getByRole("dialog",{name:"查看原图"});
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button",{name:"上一张"}).click();
  await expect(page.locator(".lm-product-image")).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("搜索旁单按钮切换探索频道，切换后保留模型筛选与改件类型", async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/mod-parts");
  const switcher = page.locator(".lm-topbar__right .lm-explore-switch");
  await expect(switcher).toHaveAccessibleName("切换到模型库");
  await expect(switcher).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await expect(switcher).toHaveCSS("border-top-width","0px");
  await expect(page.locator(".lm-explore-switch + button")).toHaveAccessibleName("搜索改件");
  await expect(page.locator(".lm-search__input")).toHaveCount(0);
  await applyPartFilters(page, "图文展示");
  await expect(page.locator(".lm-note").first()).toHaveAttribute("aria-label", /（图文展示）$/);
  await expect(page.locator(".lm-discovery__stale")).toHaveCount(0);
  const partCover = await page.locator(".lm-discovery__grid .lm-part-visual").first().boundingBox();
  await switcher.click();
  await expect(switcher).toHaveAccessibleName("切换到改件");
  const kitCover = page.locator(".lm-library-art").first();
  await expect(kitCover).toBeVisible();
  await expect.poll(async () => {
    const box = await kitCover.boundingBox();
    return box && { x: box.x, width: box.width, height: box.height };
  }).toEqual({ x: partCover!.x, width: partCover!.width, height: partCover!.height });
  expect(partCover!.y).toBeLessThan((await kitCover.boundingBox())!.y);
  await expect(page.locator(".lm-explore-switch + button")).toHaveAccessibleName("搜索模型");
  await expect(page.getByRole("link",{name:"探索",exact:true})).toHaveAttribute("aria-current","page");
  await expect(page.getByRole("button",{name:"比例，全部比例"})).toHaveText("比例");
  await page.getByRole("button",{name:"比例，全部比例"}).click();
  await page.getByRole("menuitemradio",{name:"1/100",exact:true}).click();
  await switcher.click();
  await expect(page.locator(".lm-discovery__filter-open")).toHaveAccessibleName("筛选，图文展示");
  await switcher.click();
  await expect(page.getByRole("button",{name:"比例，1/100"})).toBeVisible();
});
