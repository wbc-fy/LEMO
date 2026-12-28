// 日本万代月历只读商品名、编号和公示档期。禁止把图片、价格、预订或到货推断写入档案。
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { combineReleases, releaseList, releaseSchema, releaseKey } from "../../src/lib/kitReleases.ts";
import { validBarcode } from "../../src/lib/kitProduct.ts";
import { download } from "./model-sources.mjs";

export function parseCalendar(html, month, checked) {
  const title = month.replace("-", "年")+"月";
  if (!html.includes(title+"発売の商品") || !html.includes("BANDAI SPIRITS")) throw Error("未核实发售日历月份");
  const items = [];
  for (const section of html.split(/<h3 class="m_titleB__title">/).slice(1)) {
    if (!section.startsWith(title)) continue;
    const day = section.slice(title.length).match(/^(\d{2})日/)?.[1];
    if (!day && !section.startsWith(title+"予定")) continue;
    for (const card of section.split('class="m_panel__listItem"').slice(1)) {
      const jan = card.match(/href="\/products\/search\/detail\.php\?prd_id=(\d{13})000&(?:amp;)?grp_id=5325"/)?.[1];
      const name = card.match(/class="m_cardA__title">([^<]+)<\/div>/)?.[1]?.replaceAll("&amp;","&").trim();
      if (!jan || !validBarcode(jan) || !name || /プラコロ|ガンダム用 |オプション|パーツ|デカール|再販|再生産|再出荷|次発送|ウェポン|ウエア|専用台座/.test(name)) continue;
      const group = /30MS|Figure-rise Standard.*(?:ミオリネ|スレッタ)/i.test(name) ? "机娘" :
        /ガンダム|^(?:30MM|HG|MG|RG|PG|EG|SD|フルメカニクス)/i.test(name) ? "机甲" : "其他模型";
      const result = releaseSchema.safeParse({brand:"万代",jan,name,group,date:month+(day?"-"+day:""),checked});
      if (result.success) items.push(result.data);
    }
  }
  return items;
}

export function reconcile(history, latest, known) {
  const matches = new Map();
  for (const kit of known) {
    if (!kit.jan || !["万代","寿屋"].includes(kit.brand)) continue;
    const key = releaseKey(kit);
    matches.set(key, matches.has(key) ? null : kit);
  }
  const merged = new Map(combineReleases(history).map(row=>[releaseKey(row),row]));
  const conflicts = new Set();
  const current = new Map();
  for (const row of latest) {
    const key = releaseKey(row);
    const other = current.get(key);
    if (other && other.date!==row.date) conflicts.add(key);
    current.set(key,row);
  }
  for (const [key,row] of current) {
    const old = merged.get(key);
    if (conflicts.has(key) || (old && old.checked > row.checked)) continue;
    const previous = old && old.date!==row.date ? old.date : old?.previous;
    merged.set(key,{...row,previous});
  }
  return [...merged].map(([key,row])=>{
    const id=matches.get(key)?.id;
    return {...row,kitId:id && /^[a-z0-9]{15}$/.test(id) ? id : undefined};
  });
}

export async function refreshReleases(dir, known, today, read=download) {
  const dest = join(dir,"kit-releases.json");
  const history = await readFile(dest,"utf8").then(raw=>releaseList.parse(JSON.parse(raw))).catch(e=>{
    if (e.code!=="ENOENT") throw e;
    return [];
  });
  const items = [];
  let failures = 0;
  for (let i=0;i<6;i++) {
    if(i) await sleep(1200);
    const date = new Date(today.slice(0,7)+"-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth()+i);
    const month = date.toISOString().slice(0,7);
    const url = "https://www.bandaispirits.co.jp/products/calendar/?category=2&month_frm="+month.slice(5)+"&year_frm="+month.slice(0,4);
    try {
      const html = await read(url);
      if (/captcha|verify you|アクセスが集中/i.test(html)) throw Error("访问受限");
      items.push(...parseCalendar(html,month,today));
    } catch(e) {
      failures++;
      console.warn("万代日历未更新",month,e.message.slice(0,80));
      if (/401|403|429|访问受限|登录|验证/.test(e.message) || failures>=2) break;
    }
  }
  if (!items.length) throw Error("未取得新档期，保留已有快照");
  const rows = reconcile(history,items,known).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,1500);
  await mkdir(dir,{recursive:true});
  const tmp=dest+"."+process.pid+".tmp";
  await writeFile(tmp,JSON.stringify(releaseList.parse(rows)),{mode:0o600});
  await rename(tmp,dest);
  return {observed:items.length,failures};
}
