import { chromium } from "playwright";
import robots from "robots-parser";
import { parse } from "node-html-parser";
import { setTimeout as sleep } from "node:timers/promises";
import { matches, product, targets } from "./kit-market.mjs";

export const agent = "LEMOPriceBot/1.0 (+https://lemo67.com)";
const origin = "https://tao.hooos.com";
const sources = [
  ["bandai002316367","564535791416"],
  ["cnmodel00000004","AZOzxWnuzt4j8YRdk7SmmyUvtn-BmWKKNHZAdW6gmvuo"],
  ["cnmodel00000029","M5wzq5juKtXjRa803pcVV3cQtA-WkRwwpuQwp2rygqFdo"],
];

async function download(url, limit, policy = false) {
  const response = await fetch(url, {
    headers:{"User-Agent":agent}, redirect:"manual", signal:AbortSignal.timeout(15000),
  });
  if (policy && response.status === 404) return "";
  if (response.status !== 200 || !response.body) throw Error("HTTP "+response.status);
  if (policy && response.headers.get("content-type")?.includes("html")) throw Error("规则页无效");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > limit) throw Error("页面超限");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// 每轮重新读取规则。无法确定授权、重定向或等待时间过长时停止该站点。
export function accessCheck(read = download) {
  const policies = new Map();
  return async url => {
    const host = new URL(url).origin;
    if (!policies.has(host)) {
      const path = host+"/robots.txt";
      try {
        const rules = robots(path, await read(path, 512000, true));
        policies.set(host,{rules,last:Date.now()});
      } catch { policies.set(host,null); }
    }
    const entry = policies.get(host);
    if (!entry) return "无法读取站点规则";
    const delay = Math.max(1.2,entry.rules.getCrawlDelay("LEMOPriceBot") || 0);
    if (!entry.rules.isAllowed(url,"LEMOPriceBot") || delay > 60) return "站点限制自动访问";
    await sleep(Math.max(0,entry.last + delay*1000 - Date.now()));
    entry.last = Date.now();
  };
}

export function parseGuide(target, html) {
  const doc = parse(html);
  const main = doc.querySelector("article [info]");
  const title = main?.querySelector("h1")?.text.trim() || "";
  const text = main?.text || "";
  if (!matches(target,title) || /金属色|佛怒红莲|改色|配色|售罄|下架|无货|缺货/.test(text))
    return {reason:"版本或在售状态不符"};
  const fields = main.querySelectorAll("p i").map(el=>el.text.trim());
  const shop = fields.find(s=>s.startsWith("店铺："))?.slice(3).trim();
  if (!shop || !fields.includes("商城：淘宝")) return {reason:"平台或店铺不明"};
  const prices = main.querySelectorAll("em b[p]");
  const amount = prices[0]?.text.trim() || "";
  const label = prices[0]?.parentNode.querySelector("i")?.text.trim();
  const meta = key=>doc.querySelector('meta[property="'+key+'"]')?.getAttribute("content");
  const money = value=>/^\d{1,6}(?:\.\d{1,2})?$/.test(value) && Number(value)>0;
  const sale = main.querySelectorAll("em").filter(el=>el.querySelector("i")?.text.trim()==="在售价");
  const listed = sale[0]?.querySelector("b")?.text.trim();
  const reference = listed ?? amount;
  if (prices.length!==1 || !["低价","优惠价","在售价"].includes(label) ||
      sale.length>1 || (sale.length && !money(listed)) || !money(amount) ||
      Number(reference)<Number(amount) || meta("product:price:currency")!=="CNY" ||
      Number(meta("product:price:amount"))!==Number(reference))
    return {reason:"导购价格不明确"};
  const result = {title,shop,label:listed?"在售价":label,referenceCents:Math.round(Number(reference)*100)};
  const promo = main.querySelectorAll("em").find(el=>el.querySelector("i")?.text.trim()==="优惠价")?.querySelector("b")?.text.trim();
  if (listed && money(promo) && Number(promo)<Number(reference)) result.promoCents=Math.round(Number(promo)*100);
  return result;
}

export function shortlist(target, cards) {
  const links = new Map();
  for (const {title,url,price,market} of cards.slice(0,20)) {
    if (market.includes("天猫") || !matches(target,title) ||
        /金属色|佛怒红莲|改色|配色|喷涂|正义|光翼|外甲|翻模|高仿/.test(title) ||
        !/^https:\/\/tao\.hooos\.com\/goods_[\w-]+\.html$/.test(url) ||
        !/^\d{1,6}(?:\.\d{1,2})?$/.test(price) || !Number(price)) continue;
    links.set(url,Number(price));
  }
  return [...links].sort((a,b)=>a[1]-b[1]).slice(0,5).map(([url])=>url);
}

async function discover(page,target) {
  await page.goto(origin);
  await page.locator('input[name="w"]').fill(target.query);
  await Promise.all([page.waitForURL("**/search?**"),page.getByRole("button",{name:"搜优惠"}).click()]);
  const asc = page.locator('input[name="sort"][value="price_asc"]');
  await Promise.all([page.waitForURL(u=>u.searchParams.get("sort")==="price_asc"),
    asc.evaluate(el=>el.click())]);
  const cards = await page.locator('a[href^="/goods_"]').evaluateAll(anchors=>anchors.map(a=>({
    url:a.href,title:a.querySelector("h4")?.innerText || "",
    market:a.querySelector("p")?.innerText || "",price:a.querySelector("em b")?.innerText.trim() || "",
  })));
  return shortlist(target,cards);
}

// 只加载首页、搜索表单和公开详情。拦截脚本、推广跳转、外部资源及其他请求。
export async function guides(check) {
  const rows = [];
  let browser, stopped, home;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({javaScriptEnabled:false,userAgent:agent,serviceWorkers:"block"});
    page.setDefaultTimeout(15000);
    await page.route("**/*",async route=>{
      const request = route.request();
      const url = new URL(request.url());
      if (stopped || request.resourceType()!=="document" || url.origin!==origin ||
          !["/","/search"].includes(url.pathname)) return route.abort();
      try {
        const html = url.pathname==="/" && home || await read(url.href);
        if (url.pathname==="/") home=html;
        await route.fulfill({contentType:"text/html; charset=utf-8",body:html});
      } catch { await route.abort(); }
    });
    async function read(url) {
      stopped = await check(url);
      if (stopped) throw Error(stopped);
      try { return await download(url,10_000_000); }
      catch { stopped="导购请求失败"; throw Error(stopped); }
    }
    const seen = new Set();
    for (const target of targets) {
      const kit = target.kit;
      const urls = new Set(sources.filter(([key])=>key===kit).map(([,id])=>origin+"/goods_"+id+".html"));
      try {
        for (const url of await discover(page,target)) urls.add(url);
      } catch {
        rows.push({kit,reason:stopped || "导购搜索或排序不可用"});
        if (stopped) break;
      }
      if (!urls.size) rows.push({kit,reason:"前20条无精确匹配"});
      for (const url of urls) {
        if (seen.has(url)) continue;
        seen.add(url);
        const data = parseGuide(target,await read(url));
        const id = url.match(/\/goods_([1-9]\d{0,19})\.html$/)?.[1];
        const item = id && data.referenceCents ? product("taobao","https://item.taobao.com/item.htm?id="+id) : undefined;
        rows.push({kit,url,...data,item});
      }
    }
  } catch { rows.push({reason:stopped || "导购浏览器或解析异常"}); }
  finally { await browser?.close(); }
  return rows;
}

// 同店同款可能有多个推广地址。保留每种价格口径的最低候选，不能作为平台快照。
export function review(rows) {
  const selected = new Map();
  const skipped = [];
  for (const row of rows) {
    if (row.reason) { skipped.push(row); continue; }
    const target = targets.find(t=>t.kit===row.kit);
    if (!target || !row.title || !matches(target,row.title) || !Number.isSafeInteger(row.referenceCents) || row.referenceCents<=0) {
      skipped.push({kit:row.kit,url:row.url,reason:"型号或价格待核对"});
      continue;
    }
    const key = JSON.stringify([row.kit,row.shop,row.label]);
    const previous = selected.get(key);
    if (!previous || previous.referenceCents>row.referenceCents) selected.set(key,row);
  }
  const references = [...selected.values()].sort((a,b)=>a.referenceCents-b.referenceCents);
  return [...references,...skipped];
}
