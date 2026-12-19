import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { platforms } from "./kit-market.mjs";

const money = v => Number.isSafeInteger(v) && v > 0 && v <= 99999999;

export async function loadJson(path, fallback) {
  try { return JSON.parse(await readFile(path,"utf8")); }
  catch (e) { if (e.code === "ENOENT") return fallback; throw e; }
}

async function save(path, data) {
  const tmp = path+"."+process.pid+".tmp";
  await writeFile(tmp,JSON.stringify(data,null,2),{mode:0o600});
  await rename(tmp,path);
}

// 新渠道实现 ready() 和 collect(target)，只返回已通过渠道内核对的候选或跳过原因。
export async function sample(providers, targets, approved) {
  const rows = [];
  for (const [platform, provider] of Object.entries(providers)) {
    if (!Object.hasOwn(platforms,platform)) throw Error("未知平台");
    try {
      if (!await provider.ready()) throw Error("待授权备案");
      for (const target of targets) {
        const kit = target.kit;
        let items;
        try { items = await provider.collect(target); }
        catch (e) {
          if (e.code === "40009" || e.message === "待授权备案") throw e;
          rows.push({platform,kit,reason:"商品查询失败"});
          continue;
        }
        if (!items.length) rows.push({platform,kit,reason:"无匹配商品"});
        for (const item of items) {
          const {title, shop, cents} = item;
          const confirmed = !item.reason && money(cents) && [title,item.item].every(v=>typeof v==="string" && v.trim()) &&
            ((typeof shop==="string" && shop.trim()) || (platform==="pinduoduo" && shop===null)) &&
            approved.some(a => a.kit===kit && a.platform===platform && a.item===item.item &&
              a.title===title && a.shop===shop && (shop!==null || a.verifiedWithoutShop===true) &&
              a.singleStock===true && money(a.floor) &&
              cents>=a.floor && Date.parse(a.expires)>Date.now());
          rows.push({platform,kit,item:item.item,title,shop,cents,confirmed,reason:item.reason,
            referenceCents:item.referenceCents});
        }
      }
    } catch (e) {
      if (platform==="pinduoduo" && e.code==="40009") {
        rows.push({platform,reason:"拼多多账号受限 40009，已停止采价",restricted:true});
      } else {
        rows.push({platform,reason:e.message==="待授权备案" ? e.message : "渠道不可用"});
      }
    }
  }
  return rows;
}

// 同日重复执行保留每款各渠道最低价。与浏览器快照隔离，避免相互覆盖。
export async function publish(dir, hour, rows) {
  const day = Math.floor((hour+8)/24)*24-8;
  const path = join(dir,"api-"+day+".json");
  const offers = new Map();
  const fresh = rows.filter(r=>r.confirmed && !r.reason);
  if (!fresh.length) return;
  const previous = await loadJson(path,{hour:day,offers:[]});
  if (previous.hour!==day || !Array.isArray(previous.offers)) throw Error("快照异常");
  for (const {kit,platform,cents} of [...previous.offers,...fresh]) {
    if (!/^[a-z0-9]{15}$/.test(kit) || !Object.hasOwn(platforms,platform) || !money(cents)) continue;
    const key = kit+"/"+platform;
    if (!offers.has(key) || offers.get(key).cents>cents) offers.set(key,{kit,platform,cents});
  }
  if (offers.size>300) throw Error("超出导入上限");
  await mkdir(dir,{recursive:true});
  await save(path,{hour:day,offers:[...offers.values()]});
}

export async function runHour(dir, providers, targets, {watch,live}, now=Date.now) {
  const hour = Math.floor(now()/3600000);
  const path = join(dir,(live?"live-":"trial-")+hour+".json");
  if (watch && await loadJson(path,null)) return;
  const approved = live ? await loadJson(join(dir,"approved.json"),[]) : [];
  if (live && (!Array.isArray(approved) || !approved.length)) throw Error("缺少核实清单");
  const rows = await sample(providers,targets,approved);
  if (Math.floor(now()/3600000)!==hour) throw Error("跨小时丢弃本轮");
  await mkdir(dir,{recursive:true});
  if (live) await publish(dir,hour,rows);
  await save(path,{hour,rows});
  return rows;
}
