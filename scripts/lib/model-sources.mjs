import { createHash } from "node:crypto";
import { collectedSchema, newsSchema } from "../../src/lib/modelSync.ts";

// 上游固定，拒绝跟随外站给出的任意 URL。
export const brands = [
  { brand:"核金重构", uid:"7741654964" },
  { brand:"和模线", uid:"7772681952" },
  { brand:"酋长大陆", uid:"6214491717", author:"酋长大陆-超动骑兵" },
];

export async function download(url) {
  const res = await fetch(url, { redirect:"error", signal:AbortSignal.timeout(15000) });
  if (!res.ok || !res.headers.get("content-type")?.includes("text/html")) throw Error("来源不可用 " + res.status);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of res.body) {
    if ((bytes += chunk.length) > 4_000_000) throw Error("页面过大");
    chunks.push(chunk);
  }
  const s = Buffer.concat(chunks).toString("utf8");
  if (/<title[^>]*>[^<]*(登录|验证码|captcha)/i.test(s)) throw Error("需登录或验证");
  return s;
}

export function product(fields, image) {
  const id = "auto" + createHash("sha256").update(fields.brand + ":" + (fields.productNo || fields.sourceUrl)).digest("hex").slice(0,11);
  return collectedSchema.parse({ kit:{ id, grade:"other", ...fields }, image });
}

export function motorCatalog(html, prefix) {
  const rows = [];
  const base = "https://www.mdhtoy.com";
  for (const [,path,img,sku,title] of html.matchAll(/<a [^>]*href="(\/MN[PQ]\/\d+\.html)"[^>]*>\s*<img\s+src="(\/static\/upload\/image\/[^"]+)"[^>]*>\s*<p>\s*(MN[PQ]-XH\d+[A-Z]*)\s*[|-]\s*([^<>]+?)\s*<\/p>/g)) {
    if (!path.startsWith("/"+prefix+"/") || !sku.startsWith(prefix) || title.includes("敬请期待")) continue;
    rows.push(product({ brand:"摩动核", productNo:sku, name:sku+" "+title.replaceAll("-"," "),
      productType:prefix==="MNP"?"拼装":"成品", sourceUrl:base+path }, base+img));
  }
  if (!rows.length || new Set(rows.map(r=>r.kit.id)).size !== rows.length) throw Error("目录为空或品番冲突");
  return rows;
}

const clean = s => s.replace(/&amp;/g,"&").replace(/[\u200b\ufeff]/g,"").replace(/\s+/g," ").trim();
export function timeline(html) {
  const blocks = html.split('<a class="post-link"').slice(1);
  if (!blocks.length) throw Error("无法识别微博时间线");
  return blocks.flatMap(b=>{
    const source = b.match(/href="\/news\/detail\/(\d{16})\.html"/)?.[1];
    const text = clean(b.match(/class="post-text">([^<]+)/)?.[1] || "");
    if (!source || /恭喜|抽奖|转发|直播间|\/\/@|小程序|开奖|中奖|售后服务|投票|优惠券|满减/.test(text)) return [];
    const topic = /展会|参展|展位|亮相|Wonder Festival|IBTE/i.test(text) ? "展会" :
      /补款通告|出货公告|陆续出货|开始发货|开启补款|开始补款|延期公告/.test(text) ? "出货" :
      /优化说明|改良公告|修正公告/.test(text) ? "改良" :
      /新品预告|新品公开|预售开启|开启预订|配置及特典|新品发布/.test(text) ? "新品" : "";
    return topic ? [{source,topic,text}] : [];
  });
}

export function parsePost(html, account, entry, today) {
  const raw = html.match(/<script type="application\/ld\+json">([^<]+)</)?.[1];
  const item = raw && JSON.parse(raw)["@graph"]?.find(x=>x["@type"]==="NewsArticle");
  const {source,topic,text} = entry;
  const {brand,uid,author=brand} = account;
  if (!item || item.url!=="https://www.sina.cn/news/detail/"+source+".html" ||
      item.author?.name!==author || item.author?.url!=="https://weibo.com/u/"+uid) throw Error("原帖作者或地址不符");
  const date = item.datePublished?.slice(0,10);
  if (!date || date>today) throw Error("发布日期异常");
  const title = clean(item.headline || "");
  if (!title || title.length>60 || /[<>@#]|https?:|抽奖|转发|直播|红包|中奖/.test(title)) throw Error("需审核标题");
  const markers = { "展会":/WF\s*20|ChinaJoy|IBTE|参展|展会|展品|展览|漫展/i, "新品":/新品|预订|发售|预售|配置|上市|公开|预告/, "出货":/补款|出货|发货|延期/, "改良":/改良|优化|调整|修正/ };
  if (!markers[topic].test(title) || /祝.*安康|抽选|福利|加群|等你/.test(title)) throw Error("标题缺少可靠的事件信息");
  const subject = text.match(/[「《]([^」》]{2,26})[」》]/)?.[1];
  const scale = text.match(/\b1\/\d{1,3}\b/)?.[0];
  const kind = text.includes("拼装")?"拼装模型":text.includes("可动模型")?"可动模型":"";
  const summary = [subject && !/[，。！？]/.test(subject) && !title.includes(subject) ? subject : "",scale,kind].filter(Boolean).join(" · ");
  return newsSchema.parse({source,brand,topic,date,title,summary});
}

export const norm = s => s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}]/gu,"");
export function duplicate(kit, known) {
  return known.find(x=>x.id===kit.id || x.sourceUrl===kit.sourceUrl ||
    (x.brand===kit.brand && ((kit.productNo && x.productNo===kit.productNo) || norm(x.name)===norm(kit.name))));
}
