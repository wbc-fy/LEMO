import { applyPartFilters } from "../support/partFilters";
import { expect, test } from "../support/fixtures";
import { loginAs, state } from "../support/helpers";

async function scanKit(page: import("@playwright/test").Page) {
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
  await expect(page.locator(".lm-library-open")).toHaveAttribute("href", "/kits/cnmodel00000004");
}

test("热门趋势只展示每日名单中的在库型号，缺报不影响入选", async ({ page }) => {
  const failed: string[] = [];
  page.on("response", res => {
    if (res.url().includes("/_next/static/") && res.status() >= 400) failed.push(res.url());
  });
  await page.goto("/kits");
  const cards = page.locator(".lm-library-open");
  await expect(cards).toHaveCount(30);
  expect(await page.evaluate(() => "next" in window)).toBe(true);
  expect(failed).toEqual([]);
  const filter = page.getByRole("button", { name: "热门趋势", exact: true });
  for (const width of [360, 390, 960, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await filter.click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toHaveAttribute("href", "/kits/cnmodel00000001");
    await expect(page.locator(".lm-trend-tag")).toHaveText("热门趋势");
    await expect(page).toHaveURL(/trend=1/);
    await filter.click();
    await expect(cards).toHaveCount(30);
  }
});

test("旧版安卓 WebView 缺少静态取消接口且走势请求失败时仍可浏览、排序和搜索", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 840 });
  await page.addInitScript(() => {
    Reflect.deleteProperty(AbortSignal, "any");
    Reflect.deleteProperty(AbortSignal, "timeout");
  });
  await page.route("**/api/kits/trends", route => route.fulfill({ status: 503 }));
  await page.goto("/kits");
  await expect(page.getByRole("button", { name: /页内筛选/ })).toHaveCount(0);
  await expect(page.getByLabel("搜索模型资料")).toHaveCount(0);
  const cards = page.locator(".lm-library-open");
  await expect(cards).toHaveCount(30);
  await page.getByRole("button", { name: /^排序，/ }).click();
  await page.getByRole("menuitemradio", { name: "价格从低到高" }).click();
  await expect(cards).toHaveCount(30);
  await page.getByRole("button", { name: "搜索模型", exact: true }).click();
  await page.locator(".lm-search-page input").fill("御姐鸡娘");
  await expect(page.locator('.lm-search-page__kits a[href="/kits/gallerykit00001"]')).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveCount(30);
});

test("模型库后退保留原推荐，重新进入优先换款", async ({page}) => {
  await page.goto("/kits");
  const cards = page.locator(".lm-library-open");
  const links = async () => {
    await expect(cards).toHaveCount(30);
    return cards.evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
  };
  const first = await links();
  await page.getByRole("button", { name: "搜索模型", exact: true }).click();
  await expect(page.locator(".lm-search-page input")).toBeVisible();
  await page.goBack();
  expect(await links()).toEqual(first);
  await page.getByRole("button", { name: "切换到改件", exact: true }).click();
  await page.getByRole("button", { name: "切换到模型库", exact: true }).click();
  const next = await links();
  expect(next.filter(id => first.includes(id))).toEqual([]);
});

test("模型详情返回时保持两页顺序和原卡片位置，刷新只轮换首批", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kits");
  const cards = page.locator(".lm-library-open");
  const links = () => cards.evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
  await expect(cards).toHaveCount(30);
  await page.getByRole("button", { name: "加载更多", exact: true }).click();
  await expect(cards).toHaveCount(60);
  const before = await links();
  const card = cards.nth(38);
  await card.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const top = () => card.evaluate(node => node.getBoundingClientRect().top);
  const originalTop = await top();
  await card.click();
  await expect(page.locator("main h1").first()).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveCount(60);
  expect(await links()).toEqual(before);
  await expect.poll(async () => Math.abs(await top() - originalTop)).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(cards).toHaveCount(30);
  expect((await links()).filter(id => before.slice(0, 30).includes(id))).toEqual([]);
});

test("首批轮换与真实曝光分开，滚到末尾再进入后才保留末款曝光", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/kits");
  const cards = page.locator(".lm-library-open");
  await expect(cards).toHaveCount(30);
  const last = (await cards.last().getAttribute("href"))!.split("/").pop()!;
  const rounds = () => page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(k => k.startsWith("lemo.kits.firstPage."));
    return (key ? JSON.parse(sessionStorage.getItem(key)!).rounds : []) as { seen: string[] }[];
  });
  await expect.poll(async () => (await rounds())[0]?.seen.length).toBeGreaterThan(0);
  expect((await rounds())[0].seen).not.toContain(last);
  await cards.last().scrollIntoViewIfNeeded();
  await expect.poll(async () => (await rounds())[0]?.seen).toContain(last);
  await page.reload();
  await expect(cards).toHaveCount(30);
  expect((await rounds())[1].seen).toContain(last);
  expect(await cards.evaluateAll(nodes => nodes.map(n => n.getAttribute("href")))).not.toContain("/kits/" + last);
});

test("暂停搜索记录时不在当前标签页写入推荐型号", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lemo.search.paused.v1", "1"));
  await page.goto("/kits");
  await expect(page.locator(".lm-library-open")).toHaveCount(30);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith("lemo.kits.firstPage.")))).toEqual([]);
});

test("模型库推荐翻页不重排，价格和发售日均可双向排序", async ({page}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/collections/kit_prices/records**", route => {
    const hour = Math.floor(Date.now()/3600000);
    const items = ["cnmodel00000001","cnmodel00000002"].map((kit,i) =>
      ({ kit, hour, jd: 9000+i*1000, pinduoduo:0, taobao:0 }));
    return route.fulfill({json:{page:1,totalPages:1,perPage:1000,totalItems:2,items}});
  });
  await page.goto("/kits");
  const cards = page.locator(".lm-library-open");
  await expect(cards).toHaveCount(30);
  const first = await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute("href")));
  await page.getByRole("button",{name:"加载更多",exact:true}).click();
  await expect(cards).toHaveCount(60);
  const both = await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute("href")));
  expect(both.slice(0,30)).toEqual(first);
  expect(new Set(both).size).toBe(60);
  const sort = page.getByRole("button",{name:/^排序，/});
  await sort.click();
  await page.keyboard.press("Escape");
  await expect(sort).toBeFocused();
  for (const [name, id] of [["价格从低到高","cnmodel00000001"],["价格从高到低","cnmodel00000002"]]) {
    await sort.click();
    await page.getByRole("menuitemradio",{name}).click();
    await expect(cards.first()).toHaveAttribute("href","/kits/"+id);
  }
  for (const name of ["发售从新到旧", "发售从旧到新"]) {
    await sort.click();
    await page.getByRole("menuitemradio",{name}).click();
    await expect(cards.first()).toContainText(/\d{4}-\d{2}-\d{2}/);
    const dates = (await cards.allInnerTexts()).map(t=>t.match(/\d{4}-\d{2}-\d{2}/)?.[0]).filter(Boolean);
    expect(dates.length).toBeGreaterThan(1);
    const sorted = [...dates].sort();
    expect(dates).toEqual(name === "发售从新到旧" ? sorted.reverse() : sorted);
  }
});

test("条码定位商品，区分同机体其他版本，入柜后刷新保留", async ({ page }) => {
  await loginAs(page, state.accounts.bob);
  await page.goto("/kits");
  await scanKit(page);
  await page.getByLabel("搜索模型资料").fill("4549660048831");
  await expect(page.locator(".lm-library-card")).toHaveCount(1);
  await expect(page.locator(".lm-library-card")).toContainText("图源 · BANDAI SPIRITS");
  await page.locator(".lm-library-open").click();
  await expect(page.getByRole("link",{name:"图源 · BANDAI SPIRITS ↗"})).toBeVisible();
  await expect(page.getByRole("heading", { name: "MG 自由高达 Ver.2.0" })).toBeVisible();
  await expect(page.locator(".lm-product-intro")).toContainText("全弹发射");
  await expect(page.getByRole("link", { name: "单品介绍来源 ↗" })).toHaveAttribute("href", /prd_id=4549660048831000$/);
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
  await scanKit(page);
  await expect(page.locator(".lm-library-card")).toHaveCount(1);
  await expect(page.locator(".lm-library-card")).toContainText("图源 · 和模线");
  await page.locator(".lm-library-open").click();
  await expect(page.getByRole("heading",{name:"超限零点 拳击手 巴奇"})).toBeVisible();
  const buy = page.locator(".lm-library-buy");
  await expect(buy.getByRole("link",{name:/拼多多/})).toHaveAttribute("href",/yangkeduo\.com\/search_result/);
  await expect(buy.getByRole("link",{name:/淘宝/})).toHaveAttribute("href",/^https:\/\/s\.taobao\.com\/search\?q=.+/);
  await expect(buy.getByRole("link",{name:/京东/})).toHaveAttribute("href",/^https:\/\/search\.jd\.com\/Search\?keyword=.+/);
  await expect(page.locator("#kit-prices")).toHaveText("暂无价格数据");
  await expect(page.locator("#kit-prices *")).toHaveCount(0);
});

test("授权产品图可选副图、全屏看原图和返回，来源独立于交易", async ({page}) => {
  await page.goto("/kits");
  await scanKit(page);
  await page.getByLabel("搜索模型资料").fill("图库测试机甲");
  const cover = page.locator('.lm-library-open[href="/kits/gallerykit00001"] img');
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
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/kits\/gallerykit00001$/);
  await expect(image).toContainText("1 / 2");
  await image.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/kits$/);
  await expect(page.getByLabel("搜索模型资料")).toHaveValue("图库测试机甲");
  await expect(cover).toBeVisible();
});

test("搜索旁单按钮切换探索频道，切换后保留模型筛选与改件类型", async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto("/mod-parts");
  await expect(page.getByRole("button", { name: /页内筛选/ })).toHaveCount(0);
  await expect(page.locator(".lm-discovery__search")).toHaveCount(0);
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

test("价格行情仅有单一来源或请求失败时按可用数据展示", async ({page}) => {
  const hour = Math.floor((Date.now() / 3600000 + 8) / 24) * 24 - 8;
  const panel = page.locator("#kit-prices");
  let mode = "market";
  await page.route("**/api/lemo/kit-market?**", route => mode === "error" ? route.fulfill({status:503}) :
    route.fulfill({json:{days:[{hour,cents:mode === "market" ? 10000 : 0,count:mode === "market" ? 3 : 1,comparable:false}]}}));
  await page.route("**/api/collections/kit_prices/records**", route => {
    const items = mode === "low" && route.request().url().includes("hour") &&
      new URL(route.request().url()).searchParams.get("filter")?.includes("hour <")
      ? [{kit:"gallerykit00001",hour:hour-120*24,jd:9000,taobao:0,pinduoduo:0}] : [];
    return route.fulfill({json:{page:1,totalPages:1,perPage:100,totalItems:items.length,items}});
  });
  await page.goto("/kits/gallerykit00001");
  await expect(panel.getByRole("slider")).toHaveAttribute("aria-valuetext",/¥100.00/);
  await expect(panel.locator("dl")).toHaveCount(0);
  mode = "low";
  await page.reload();
  await expect(panel.getByRole("slider")).toHaveAttribute("aria-valuetext",/¥90.00/);
  await expect(panel.getByText("已过期",{exact:false}).first()).toBeVisible();
  await expect(panel).not.toContainText("今日最低");
  mode = "empty";
  await page.reload();
  await expect(panel).toHaveText("暂无价格数据");
  mode = "error";
  await page.reload();
  await expect(panel).toHaveText("报价暂时无法加载");
});

for (const width of [360, 390, 960, 1280]) {
  test("各平台每日最低价与历史报价 " + width, async ({page}) => {
    await page.setViewportSize({ width, height: 850 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const chunks: number[] = [];
    cdp.on("Network.responseReceived", ({response}) => {
      if (response.url.includes("/_next/static/") && response.url.endsWith(".js")) chunks.push(response.status);
    });
    const hour = Math.floor((Date.now() / 3600000 + 8) / 24) * 24 - 8;
    await page.route("**/api/lemo/kit-market?**", route => route.fulfill({json:{days:
      [367, 2, 1, 0].map((n,i) => ({hour:hour-n*24, cents:10000+i*100, count:3, comparable:i>1}))
    }}));
    let historyRequests = 0;
    await page.route("**/api/collections/kit_prices/records**", async route => {
      const past = new URL(route.request().url()).searchParams.get("filter")?.includes("hour <");
      if (past) historyRequests++;
      const items = past
        ? [{hour:hour-100*24,jd:6000,taobao:0,pinduoduo:7100}]
        : [{hour,jd:13500,taobao:12999,pinduoduo:11900},
          {hour:hour-24,jd:9900,taobao:0,pinduoduo:8000},{hour:hour-22,jd:8900,taobao:0,pinduoduo:8500}];
      await route.fulfill({json:{page:1,totalPages:1,perPage:100,totalItems:items.length,
        items:items.map(row=>({...row,kit:"cnmodel00000004"}))}});
    });
    await page.goto("/kits");
    await page.waitForFunction(() => "next" in window);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every(code=>code===200)).toBe(true);
    await scanKit(page);
    await page.locator(".lm-library-open").click();
    const panel = page.locator("#kit-prices");
    const market = page.getByRole("region",{name:"价格行情"});
    await expect(market.locator(".lm-price-value")).toContainText("¥103.00");
    const all = market.getByRole("button",{name:"全部"});
    const skin = () => all.evaluate(el => {
      const css = getComputedStyle(el);
      return [css.background,css.opacity,css.boxShadow,css.height,css.width];
    });
    const before = await skin();
    await all.dispatchEvent("pointerdown",{pointerType:"touch",pointerId:9,isPrimary:true,clientX:0});
    await page.waitForTimeout(650);
    expect(await skin()).toEqual(before);
    await all.dispatchEvent("pointermove",{pointerType:"touch",pointerId:9,isPrimary:true,clientX:80});
    await expect(all).not.toHaveAttribute("data-lm-pressed","");
    await expect(all).toHaveAttribute("aria-pressed","false");
    expect(await skin()).toEqual(before);
    await page.emulateMedia({reducedMotion:"reduce"});
    await all.click();
    for (const name of ["周线","月线","年线","日线"]) {
      const button = market.getByRole("button",{name});
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed","true");
      await market.getByRole("slider").press("Home");
      await expect(market.locator(".lm-price-value")).toContainText("¥100.00");
      await market.getByRole("slider").press("End");
      await expect(market.locator(".lm-price-value")).toContainText("¥103.00");
      expect(await market.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await expect(panel.locator("dd")).toContainText(["¥119.00","¥129.99","¥135.00"]);
    await expect(panel.getByRole("heading",{name:"价格行情"})).toBeVisible();
    await expect(panel.getByText("仅供参考", {exact:true})).toBeVisible();
    await panel.getByText("价格说明").click();
    await expect(panel).toContainText("数据来自拼多多、淘宝、京东的部分商品报价");
    await expect(panel).toContainText("不代表全网最低价");
    const statement = panel.getByRole("complementary", {name:"乐模消费倡议"});
    await expect(statement).toBeVisible();
    await expect(statement).toContainText("本站反对价格炒作，倡导理性消费。");
    await expect(statement).toContainText("价格短期内快速上涨时，不建议追高买入。");
    await expect(statement).toContainText("请结合实际需求和预算");
    await panel.getByText("价格说明").click();
    await panel.getByRole("button",{name:"7日",exact:true}).click();
    const low = panel.getByRole("button",{name:/今日最低/});
    await low.evaluate(el => el.scrollIntoView({block:"center"}));
    const top = await low.evaluate(el => el.getBoundingClientRect().top);
    await low.click();
    await expect(panel.getByRole("slider")).toHaveCount(1);
    await expect(panel.locator(".lm-price-value")).toContainText("¥119.00");
    await panel.getByRole("button",{name:/市场参考价/}).click();
    await expect(panel.locator(".lm-price-value")).toContainText("¥103.00");
    expect(Math.abs(await low.evaluate(el => el.getBoundingClientRect().top) - top)).toBeLessThan(2);
    await low.click();
    await panel.getByRole("button",{name:"淘宝"}).click();
    await expect(panel.locator(".lm-price-value")).toContainText("¥129.99");
    await panel.getByRole("button",{name:"京东"}).click();
    await panel.getByRole("button",{name:"7日",exact:true}).click();
    await expect(panel.locator(".lm-price-value")).not.toContainText("%");
    await panel.getByRole("slider").press("ArrowLeft");
    await expect(panel.locator(".lm-price-value")).toContainText("¥89.00");
    expect(historyRequests).toBe(0);
    await panel.getByText("历史价格",{exact:true}).click();
    await expect(panel.locator("td")).toHaveText(["¥80.00","—","¥89.00","¥71.00","—","¥60.00"]);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await cdp.detach();
  });
}

test("从扩展草稿核对预订，主动确认后送审，待审金额不计入走势",async({page})=>{
  await loginAs(page,state.accounts.bob);
  const kit="bandai002316367";
  const draft={kit,platform:"pinduoduo",item:"12345",sku:"",tmall:false,title:"测试预订定金",
    kind:"deposit",cents:2700,ship:"2027年3月",shop:"测试模型店",variant:"整盒标准版",captured:Date.now()};
  const link="/kits/"+kit+"#quote="+encodeURIComponent(JSON.stringify(draft));
  let writes=0;
  page.on("request",req=>{
    if(req.method()==="POST" && req.url().includes("/kit_quote_reviews/records")) writes++;
  });
  await page.goto(link);
  const panel=page.locator(".lm-quote-review");
  await expect(panel).toContainText("预订定金 ¥27.00");
  await expect(panel).toContainText("2027年3月");
  expect(writes).toBe(0);
  await panel.getByRole("button",{name:"确认提交审核"}).click();
  await expect(panel).toContainText("已提交审核");
  expect(writes).toBe(1);
  await expect(page.locator("#kit-prices")).not.toContainText("¥27.00");
  await expect(page).not.toHaveURL(/#quote=/);
});
