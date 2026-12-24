import { catalogCards } from "./official-catalogs.mjs";
import { gtin } from "./catalog-rules.mjs";

const categories = [9, 6, 5, 1, 10, 7, 8];
const base = "https://manual.bandai-hobby.net";
const key = s => String(s || "").normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]/gu,"");
const accessory = /用(?:拡張|パーツ|LED|武器|エフェクト)|拡張セット|オプションパーツ|デカール|武器セット/;

export function coverageIndex(records) {
  const links = new Set(), titles = new Set(), numbers = new Set(), codes = new Set();
  for (const r of records) {
    if (r.brand !== "万代") continue;
    for (const url of [r.manualUrl,r.sourceUrl]) if (url) links.add(url);
    if (r.productNo) numbers.add(r.productNo);
    if (gtin(r.jan)) codes.add(gtin(r.jan));
    for (const title of [r.name,r.englishName,...(r.aliases || "").split(/[,，、]/)]) {
      if (title) titles.add(key(title));
    }
  }
  return r => numbers.has(r.productNo) || codes.has(gtin(r.jan)) || links.has(r.sourceUrl) ||
    titles.has(key(r.name)) || titles.has(key(r.englishName));
}

export function priorityFor(alerts, now) {
  const aliases = [["元祖","RX782"],["海牛","HINU"],["沙扎比","SAZABI"],["能天使","EXIA"],["独角兽","UNICORN"],["扎古","ZAKU"],["神高达","GODGUNDAM"],["命运","DESTINY"]];
  const translate = w => aliases.reduce((s,[from,to])=>s.replace(from,to),w).replace("Ν","NU");
  const words = alerts.filter(a => a.hits >= 3 && a.last > now-86400000 && a.last <= now)
    .map(a => key(a.term).replace(/^(万代|BANDAI)/,"")).filter(w => w.length >= 3);
  return r => {
    if (!words.length) return false;
    const fields = [r.name,r.englishName,r.productNo,r.code].filter(Boolean)
      .map(s => key(s.replace(/1\/\d+\s*/g,"")));
    return words.some(w => fields.some(t => t.includes(w) || translate(t).includes(translate(w))));
  };
}

// 按厂商分区轮转，每次最多一页及一条缺品番详情。只有完整翻到末页才清理旧快照。
export async function inspectSeries({db,get,records,now,alerts}) {
  db.exec(`CREATE TABLE IF NOT EXISTS series_pages(cat INTEGER PRIMARY KEY,page INTEGER,started INTEGER,seen INTEGER);
    CREATE TABLE IF NOT EXISTS series_cards(cat INTEGER,url TEXT,name TEXT,en TEXT,sku TEXT,seen INTEGER,PRIMARY KEY(cat,url))`);
  for (const cat of categories) db.prepare("INSERT OR IGNORE INTO series_pages VALUES(?,1,0,0)").run(cat);
  const cursor = db.prepare("SELECT * FROM series_pages ORDER BY seen,cat LIMIT 1").get();
  const {cat,page} = cursor;
  const known = coverageIndex(records);
  const hot = priorityFor(alerts,now);
  const started = page === 1 ? now : cursor.started;
  const latest = db.prepare("SELECT max(seen) t FROM series_pages").get().t;
  let status = "等待轮询";
  if (now - latest >= 600000) {
    try {
      const html = String(await get(base + "/?categories%5B0%5D="+cat+"&page="+page));
      const cards = catalogCards({brand:"万代"},html);
      const more = html.includes("page="+(page+1)+'"');
      if (cards.length > 20 || (more && cards.length !== 20) ||
          (page !== 1 || more) && !html.includes('is-current">'+page+'<')) throw Error();
      db.exec("BEGIN");
      const save = db.prepare(`INSERT INTO series_cards VALUES(?,?,?,?,'',?)
        ON CONFLICT(cat,url) DO UPDATE SET name=excluded.name,en=excluded.en,seen=excluded.seen,sku=CASE WHEN sku='-' THEN '' ELSE sku END`);
      for (const r of cards) save.run(cat,r.sourceUrl,r.name,r.englishName,now);
      if (!more) db.prepare("DELETE FROM series_cards WHERE cat=? AND seen<?").run(cat,started);
      db.prepare("UPDATE series_pages SET page=?,started=?,seen=? WHERE cat=?").run(more?page+1:1,started,now,cat);
      db.exec("COMMIT");
      status = "已核对";
      const missing = db.prepare("SELECT url AS sourceUrl,name,en AS englishName FROM series_cards WHERE sku='' ORDER BY seen,url")
        .all().find(r=>!known(r) && !accessory.test(r.name));
      if (missing) {
        const detail = String(await get(missing.sourceUrl));
        const sku = detail.match(/品番\s*<span class="bl_detail_box_title_en">[^]*?<\/dt>\s*<dd class="bl_detail_box_txt">(\d{7})<\/dd>/)?.[1];
        db.prepare("UPDATE series_cards SET sku=? WHERE url=?").run(sku || "-",missing.sourceUrl);
      }
    } catch {
      if (db.isTransaction) db.exec("ROLLBACK");
      db.prepare("UPDATE series_pages SET seen=? WHERE cat=?").run(now+6*3600000,cat);
      status = "来源异常，暂停六小时";
    }
  }
  const all = db.prepare("SELECT DISTINCT url AS sourceUrl,name,en AS englishName,nullif(sku,'-') AS productNo FROM series_cards").all();
  const gaps = all.filter(r=>!known(r) && !accessory.test(r.name))
    .map(r=>({...r,priority:hot(r)})).sort((a,b)=>Number(b.priority)-Number(a.priority));
  return {cat,page,status,checked:all.length,review:gaps.length,gaps};
}
