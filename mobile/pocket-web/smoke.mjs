import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({ headless: true });
try {
  for (const legacy of [false, true]) {
    const page = await browser.newPage({ viewport: {width:390, height:830}, isMobile:true, hasTouch:true });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const origin = "https://appassets.androidplatform.net";
    const root = new URL("../android/pocketWeb/build/generated/site/",import.meta.url);
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const name = route.request().isNavigationRequest() ? "index.html" : url.pathname.slice(1);
      const file = new URL(name,root);
      if (!file.href.startsWith(root.href)) return route.abort();
      try { await route.fulfill({path:fileURLToPath(file)}); }
      catch { await route.fulfill({status:404}); }
    });
    await page.addInitScript(() => Object.defineProperty(navigator,"onLine",{get:()=>false}));
    if (legacy) await page.addInitScript(() => {
      delete Object.hasOwn;
      delete String.prototype.replaceAll;
      delete Array.prototype.at;
      delete String.prototype.at;
      delete Array.prototype.toSorted;
      delete window.structuredClone;
      delete AbortSignal.timeout;
      delete AbortSignal.any;
      delete Crypto.prototype.randomUUID;
    });
    page.setDefaultTimeout(8000);
    await page.goto(origin+"/cabinet");
    await expect(page.getByText("本机玩家的展柜")).toBeVisible();
    await expect(page.locator(".lm-bottomnav a")).toHaveCount(2);
    await page.locator(".lm-mascot__pet").click();
    await expect(page.locator('a[href="/agent"]')).toHaveCount(0);
    await page.locator(".lm-bottomnav a[href='/kits']").click();
    await expect(page.getByText(/共\s*4\d{3}\s*款/)).toBeVisible();
    await page.getByRole("button",{name:"搜索模型"}).click();
    await page.locator("input:visible").first().fill("MGEX");
    await page.getByText("MGEX 强袭自由高达",{exact:true}).first().click();
    await page.getByRole("button",{name:"加入展柜"}).click();
    await page.getByRole("button",{name:"保存入库"}).click();
    await expect(page.getByText(/已保存，查看展柜/)).toBeVisible();
    await page.goto(origin+"/cabinet");
    await expect(page.getByRole("button",{name:"藏品 MGEX 强袭自由高达",exact:true})).toHaveCount(1);
    assert.deepEqual(errors,[]);
    if (legacy) {
      // 模拟卡片渲染再次故障，验证不会连累底栏，切回展柜仍有已存藏品。
      await page.evaluate(() => { Object.hasOwn = () => { throw Error("模拟卡片异常"); }; });
      await page.locator(".lm-bottomnav a[href='/kits']").click();
      await expect(page.getByText("页面未能打开")).toBeVisible();
      await expect(page.locator(".lm-bottomnav a")).toHaveCount(2);
      await page.evaluate(() => { Object.hasOwn = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key); });
      await page.getByRole("button",{name:"重新加载"}).click();
      await expect(page.getByText(/共\s*4855\s*款/)).toBeVisible();
      await page.locator(".lm-bottomnav a[href='/cabinet']").click();
      await expect(page.getByRole("button",{name:"藏品 MGEX 强袭自由高达",exact:true})).toBeVisible();
    }
    await page.close();
    console.log(legacy ? "旧内核兼容与页面异常恢复通过" : "离线首开、双入口、小乐、型号搜索、入柜与重开通过");
  }
} finally {
  await browser.close();
}
