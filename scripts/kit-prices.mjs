// 只访问平台前台可见页面。浏览器使用专用资料目录，不读取系统浏览器或后端密钥。
import { accessCheck, agent, guides, review } from "./lib/kit-guides.mjs";
import { chromium } from "playwright";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { targets, platforms, matches, product, blocked, extract } from "./lib/kit-market.mjs";

const args = process.argv.slice(2);
const login = args.includes("--login");
const watch = args.includes("--watch");
const name = args.find(v=>!v.startsWith("--"));
if ((name && !Object.hasOwn(platforms,name)) || (login && (!name || watch))) throw Error("登录时请指定 jd、taobao 或 pinduoduo");
const dir = resolve(".model-sync/prices");
const profile = resolve(homedir(), ".lemo-market-browser");
const day = () => Math.floor((Date.now() / 3600000 + 8) / 24) * 24 - 8;
const open = platform => chromium.launchPersistentContext(resolve(profile,platform),{
  headless:!login, ...(!login ? {userAgent:agent} : {}), locale:"zh-CN", acceptDownloads:false, permissions:[],
  ...(login && platform==="pinduoduo" ? {viewport:{width:440,height:790},args:["--window-size=500,890"]} : {}),
});

async function save(file,data) {
  const path = resolve(dir,file);
  await writeFile(path+".tmp",JSON.stringify(data,null,2)+"\n");
  await rename(path+".tmp",path);
}

async function visit(page,url,detail) {
  const response = await page.goto(url,{waitUntil:"domcontentloaded",timeout:20000});
  if (!response?.ok()) return "请求失败 "+response?.status();
  await page.waitForFunction(detail=>{
    const text = document.body?.innerText || "";
    return /扫码登录|登录查看价格|手机登录|安全验证|访问过于频繁|系统繁忙|系统忙碌|服务繁忙/.test(text) ||
      (detail ? /[¥￥]\s*\d/.test(text) : document.querySelector("a[href*='item.htm'],a[href*='goods.html'],a[href*='item.jd.com/']"));
  },detail,{timeout:9000}).catch(()=>{});
  await sleep(1200);
  const body = await page.locator("body").innerText({timeout:4000});
  return blocked(page.url(),body.replace(/[\u200b-\u200d\ufeff]/g,"").slice(0,1200));
}

async function inspect(page, platform, target, url) {
  const reason = await visit(page,url,true);
  if (reason) return {reason,stop:true};
  if (product(platform,page.url())!==url) return {reason:"商品已跳转"};
  const data = await page.evaluate(({title,price})=>{
    const visible = selector=>Array.from(document.querySelectorAll(selector)).filter(el=>el.checkVisibility() && el.getClientRects().length);
    const heading = visible(title+",h1,[itemprop=name]")[0];
    const prices = visible(price+",[itemprop=price]").filter(el=>!el.closest("del,s,del *,s *"));
    const conditional = prices.some(el=>/新人价|会员价|学生价|券后|补贴后|预估|到手价|定金|尾款|划线价|起售|专享/.test(el.parentElement?.innerText || ""));
    return {
      title:heading?.innerText || document.title.split("【")[0],
      body:document.body.innerText.slice(0,1200),
      multi:visible("[class*='skuItem'],[class*='sku-item'],.tb-sku li,[class*='valueItem']").length>1,
      prices:conditional ? [] : prices.map(el=>el.innerText),
    };
  },platforms[platform]);
  return extract(target,platform,data);
}

async function collect(platform, rows, started, check, references) {
  const browser = await open(platform);
  try {
    const page = browser.pages()[0] || await browser.newPage();
    page.setDefaultTimeout(10000);
    const seen = new Set();
    let skipSearch = false;
    for (const target of targets) {
      const record = {kit:target.kit,platform};
      const urls = new Set((target[platform] || []).map(url=>product(platform,url)).filter(Boolean));
      if (platform==="taobao") for (const ref of references) {
        const item = ref.kit===target.kit && product(platform,ref.item);
        if (item) urls.add(item);
      }
      // 先采已知详情页，再从搜索补充同版商品。任何平台验证页都会终止该平台本轮任务。
      for (const phase of ["已知商品","搜索"]) {
        if (day()!==started) return;
        if (phase==="搜索") {
          if (skipSearch) continue;
          await sleep(1800);
          const search = platforms[platform].search+encodeURIComponent(target.query);
          const denied = await check(search);
          if (denied) {
            rows.push({platform,reason:denied});
            skipSearch = true;
            continue;
          }
          const reason = await visit(page,search,false);
          if (reason) { rows.push({...record,reason}); return; }
          const links = await page.locator("a[href]").evaluateAll(as=>as.filter(a=>a.checkVisibility()).map(a=>({
            href:a.href, text:[a.innerText,a.title,a.querySelector("img")?.alt].filter(Boolean).join(" "),
          })));
          const products = links.filter(link=>product(platform,link.href));
          if (!products.length) { rows.push({...record,reason:"搜索无可读商品链接"}); continue; }
          for (const link of products) {
            if (matches(target,link.text)) urls.add(product(platform,link.href));
            if (urls.size>=3) break;
          }
          if (!urls.size) rows.push({...record,reason:"无精确匹配"});
        }
        for (const url of urls) {
          if (seen.has(url)) continue;
          seen.add(url);
          await sleep(1800);
          const denied = await check(url);
          if (denied) { rows.push({...record,url,reason:denied}); continue; }
          const result = await inspect(page,platform,target,url);
          if (day()!==started) return;
          rows.push({...record,url,...result});
          if (result.stop) return;
        }
      }
    }
  } finally { await browser.close(); }
}

async function run() {
  const started=day();
  const rows=[];
  const check = accessCheck();
  let references = [];
  let guideTime;
  if (!name || name==="taobao") {
    const file = "guides-"+started+".json";
    try {
      const cached = JSON.parse(await readFile(resolve(dir,file),"utf8"));
      if (cached.version===3 && cached.hour===started && Array.isArray(cached.references)) {
        references=cached.references;
        guideTime=cached.at;
      }
    } catch { /* 本日首次采集 */ }
    if (!references.length) {
      references = await guides(check);
      guideTime=new Date().toISOString();
    }
    references=review(references);
    await save(file,{version:3,hour:started,at:guideTime,references});
    console.table(references.map(({kit,shop,label,referenceCents,reason,preorder})=>({kit,shop,label:preorder?"预订页标价":label,参考元:referenceCents/100 || reason})));
  }
  for (const platform of name ? [name] : Object.keys(platforms)) {
    try { await collect(platform,rows,started,check,references); }
    catch (error) {
      rows.push({platform,reason:error.name==="TimeoutError"?"访问超时":"浏览器或网络异常"});
    }
  }
  const report = {hour:started,at:new Date().toISOString(),rows};
  await save((name || "all")+"-latest.json",report);
  const offers=rows.filter(r=>r.cents);
  if (offers.length) await save((name || "all")+"-"+started+".json",{hour:started,offers});
  console.table(rows);
  console.log("有效报价",offers.length,"条，报告目录",dir);
  return offers.length;
}

if (login) {
  const browser=await open(name);
  try {
    const page=browser.pages()[0] || await browser.newPage();
    await page.goto(platforms[name].home,{waitUntil:"domcontentloaded"});
    console.log("请自行完成登录，关闭浏览器窗口后退出。");
    await browser.waitForEvent("close",{timeout:0});
  } finally { await browser.close(); }
} else {
  await mkdir(dir,{recursive:true});
  do {
    // 常驻进程当天重启时不重复采集。手动单次命令仍可补采。
    const today = day();
    let done = false;
    if (watch) {
      try {
        const report = JSON.parse(await readFile(resolve(dir,(name || "all")+"-latest.json"), "utf8"));
        done = report.hour === today;
      } catch { /* 尚无可用报告 */ }
    }
    const count = done ? 0 : await run();
    if (!watch) { if (!count) process.exitCode=2; break; }
    await sleep((today+24)*3600000+60000-Date.now());
  } while (watch);
}
