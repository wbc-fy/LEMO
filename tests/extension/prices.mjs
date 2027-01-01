import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const dir=resolve(process.env.LEMO_EXTENSION_DIR || "extensions/lemo-prices");
const extId=createHash("sha256").update(dir,process.platform==="win32"?"utf16le":"utf8")
  .digest("hex").slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
const ctx=await chromium.launchPersistentContext("",{channel:"chromium",headless:true,
  args:["--disable-extensions-except="+dir,"--load-extension="+dir]});
try {
  // 本地拦截测试商品和模型目录，不访问外站，不授予额外插件权限。
  const kit="bandai002316367";
  const catalog={totalPages:1,items:[{id:kit,name:"MG 自由高达 2.0",scale:"1/100",brand:"万代"}]};
  let html="";
  await ctx.route("https://**/*", async route=>{
    const url=new URL(route.request().url());
    if (url.hostname==="api.lemo67.com") return route.fulfill({json:catalog,headers:{"access-control-allow-origin":"*"}});
    await route.fulfill({contentType:"text/html; charset=utf-8",body:url.hostname==="lemo67.com"?"ok":html});
  });
  const launcher=await ctx.newPage();
  // 扩展创建的标签页可能已出现在 Chromium 目标列表中，但尚未触发 Playwright 的 page 事件。
  // 只看本次点击后新增的目标，核对实际打开的完整报价链接。
  const cdp=await ctx.newCDPSession(launcher);
  const targets=async()=> (await cdp.send("Target.getTargets")).targetInfos;
  async function reviewTab(pop) {
    const existing=new Set((await targets()).map(t=>t.targetId));
    await pop.click("button.primary");
    const deadline=Date.now()+6000;
    while(Date.now()<deadline) {
      const tab=(await targets()).find(t=>t.type==="page" && !existing.has(t.targetId) && t.url.startsWith("https://lemo67.com/kits/"));
      if(tab) return tab;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.fail("采价扩展未打开乐模报价页");
  }
  const popupUrl="chrome-extension://"+extId+"/popup.html";
  await launcher.goto(popupUrl);
  const product=await ctx.newPage();
  async function open() {
    await product.bringToFront();
    const ready=ctx.waitForEvent("page");
    await launcher.evaluate(()=>chrome.tabs.create({url:chrome.runtime.getURL("popup.html"),active:false}));
    const popup=await ready;
    await popup.waitForLoadState();
    await popup.locator("#read:enabled").waitFor({timeout:6000});
    return popup;
  }
  for(const [platform,url,price,shop,kind] of [
    ["taobao","https://item.taobao.com/item.htm?id=12345&skuId=666&spm=discard","priceText","shopName","stock"],
    ["jd","https://item.jd.com/12345.html?tracking=test","price-area","shop-name","stock"],
    ["pinduoduo","https://mobile.yangkeduo.com/goods.html?goods_id=12345&token=discard","groupPrice","mallName","deposit"],
  ]) {
    const pre=kind==="deposit";
    html='<h1>'+(pre?"预订定金 2027年3月出货 ":"")+'万代 MG 自由高达 2.0</h1><div class="'+shop+'">测试模型店</div>'+
      '<div><div class="'+price+'">'+(platform==="jd"?'<span class="price">¥227</span>':pre?'¥27':'¥235.50')+
      '</div></div><span aria-selected="true" role="option">标准版</span><aside><span itemprop="price">¥1</span></aside>';
    await product.goto(url);
    const pop=await open();
    assert.ok(await pop.locator("form").isVisible(),await pop.locator("#status").innerText());
    assert.equal(await pop.inputValue("#shop"),"测试模型店");
    assert.equal(await pop.inputValue("#variant"),"标准版");
    if(platform==="jd") {
      const ref="kit:"+kit;
      const href="https://lemo67.net/tags?type=kit&value="+encodeURIComponent(ref);
      await pop.fill("#query",href+"&tab=prices");
      await pop.selectOption("#kit",ref);
      await pop.selectOption("#kind","stock");
      await pop.click("button.primary");
      await pop.locator("#link").waitFor({timeout:4000});
      const link=await pop.inputValue("#link");
      assert.equal(link.split("#")[0],href);
      assert.equal(JSON.parse(decodeURIComponent(new URL(link).hash.slice(7))).kit,ref);
      await pop.fill("#query",href+"&value="+kit);
      assert.equal(await pop.locator("#link").isVisible(),false);
      assert.equal(await pop.locator("#kit option").count(),1);
    }
    await pop.fill("#query","自由");
    await pop.selectOption("#kit",kit);
    if(pre) {
      assert.equal(await pop.inputValue("#kind"),"deposit");
      assert.ok(await pop.locator("option[value=stock]").isDisabled());
    } else await pop.selectOption("#kind","stock");
    if (platform==="taobao") {
      const file=pop.waitForEvent("download",{timeout:6000});
      await pop.click("#save");
      const download=await file;
      const {readFile}=await import("node:fs/promises");
      const saved=JSON.parse(await readFile(await download.path(),"utf8"));
      assert.equal(saved.item,"12345");
      assert.equal(saved.sku,"666");
      assert.equal(saved.cents,23550);
      await download.delete();
    }
    const review=await reviewTab(pop);
    const reviewUrl=new URL(review.url);
    assert.equal(reviewUrl.pathname,"/kits/"+kit);
    assert.ok(reviewUrl.hash.startsWith("#quote="));
    const data=JSON.parse(decodeURIComponent(reviewUrl.hash.slice(7)));
    assert.equal(data.platform,platform);
    assert.equal(data.kit,kit);
    assert.equal(data.item,"12345");
    assert.equal(data.cents,pre?2700:platform==="jd"?22700:23550);
    assert.equal(data.kind,kind);
    if(pre) assert.match(data.ship,/2027年3月/);
    assert.ok(!review.url.includes("discard"));
    console.log(platform,data.cents,data.kind,"OK");
    await cdp.send("Target.closeTarget",{targetId:review.targetId});
    await product.locator("[role=option]").evaluate(el=>{el.textContent="另一规格";});
    await pop.click("button.primary");
    await pop.getByText(/页面或规格已变化/).waitFor({timeout:4000});
    await pop.close();
  }
  html='<div class="mainTitle--reviews">用户评价·51</div><div class="ItemTitle--item"><span class="mainTitle--a">MG 自由高达</span>已售100</div>'+
    '<div class="shopNameWrap--a"><span class="shopName--a">模型店</span>评分 4.8</div>'+
    '<div class="valueItem--a isSelected--b"><span class="valueItemText--c">基础版</span>多人加购</div>'+
    '<div class="block2--p">￥235</div>';
  await product.goto("https://item.taobao.com/item.htm?id=12345&skuId=666");
  const detail=await open();
  assert.equal(await detail.innerText("#product"),"淘宝 · MG 自由高达");
  assert.equal(await detail.inputValue("#shop"),"模型店");
  assert.equal(await detail.inputValue("#variant"),"基础版");
  assert.equal(await detail.inputValue("#amount"),"235");
  await detail.close();
  html=html.replace("￥235","平台加补后 ￥227.95 优惠前 ￥235 起");
  await product.reload();
  const discount=await open();
  assert.equal(await discount.inputValue("#amount"),"");
  await discount.close();
  html='<h1>模型</h1><div class="p-price"><span class="price">￥3,699.00</span></div><div>到手价 ¥3499</div>';
  await product.goto("https://item.jd.com/12345.html");
  const grouped=await open();
  assert.equal(await grouped.inputValue("#amount"),"3699.00");
  await grouped.close();
  await product.goto("https://mobile.yangkeduo.com/goods.html?goods_id=12345");
  for(const value of ["¥2??","¥100-199","会员价 ¥99","¥0","¥99起","¥12,34.00"]){
    html='<h1>万代模型</h1><div class="groupPrice">'+value+'</div>';
    await product.reload();
    const pop=await open();
    assert.equal(await pop.inputValue("#amount"),"");
    await pop.close();
  }
  await product.goto("https://item.jd.com.invalid/12345.html");
  const unsupported=await open();
  assert.equal(await unsupported.locator("form").isVisible(),false);
  console.log("异常价格、域名隔离 OK");
} finally {await ctx.close();}
