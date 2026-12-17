import { matches, preorderPattern } from "./kit-market.mjs";

const normalize = value => value.normalize("NFKC").toUpperCase().replace(/[\s·‐‑–—-]/g,"");
const risk = /无货|缺货|售罄|下架|已售完|多规格|混售|任选|起步价|补差|差价|空盒|单卖|散件|不含本体|仅配件|订制|定制|不含模型|展示盒|贴纸|灯组|外壳|扩展包|改造|盒损|板喷|免拼|拆卖|拆售|占位|多选|单体价|链接价|单拍|拍前咨询|(?:[3-9]\d|\d{3,})天内发货/;
const variants = /彩透|半透|透明|电镀|限定|特别版|豪华版|特装版|威武色|改色|配色|彩色版/;

// 等级必须在原始词界上识别，不能把 RGM-79D 或 GUNDAM GP03 中的字母拼成等级。
function gradeMatches(raw, grade) {
  const tokens = raw.matchAll(/(?<![A-Z])(MGEX|MGSD|MG|HG|RG|PG)(?:UC|CE|AC|FC|AW|CC|RC|IBO|BDR?|BF|SEED|AGE|00|UNLEASHED)?(?![A-Z])/g);
  let found = false;
  for (const [token, base] of tokens) {
    if (base !== grade || token === "PGUNLEASHED") return false;
    found = true;
  }
  return found;
}

// 别名只在对应的机体与系列下生效。保留原文供排除词、详情比对和人工复核使用。
function identityTerms(query, raw) {
  const title = normalize(raw);
  if (query.includes("座天使") && /二型|二号机|2号机/.test(query)) {
    if (/GNW00[13]|THRONE(?:EINS|DREI)|(?<!\d)[一三13](?:号机|型)/.test(title)) return null;
    if (!/座天使|THRONEZWEI|GNW002/.test(title) ||
        !/THRONEZWEI|GNW002(?![A-Z0-9])|(?<!\d)[二2](?:型|号机)/.test(title)) return null;
    return "座天使 二型 二号机 2号机";
  }
  if (query.includes("梅萨") && /F0?1(?!\d)/.test(query)) {
    if (!/梅萨(?!拉)/.test(title) || /F0?2|M0?1/.test(title) ||
        !/(?:^|[^A-Z0-9])F[-\s]?0?1(?![0-9A-Z])/.test(raw)) return null;
    return "F1 F01";
  }
  if (query.includes("HG") && query.includes("GP03S")) {
    if (/GP03D|石斛兰|石斛蘭|DENDROBIUM/.test(title)) return null;
    if (/GP03S(?![A-Z0-9])/.test(raw)) return "";
    if (/\bHGUC\s*#?025(?![0-9A-Z])/.test(raw) && /GP03(?![0-9A-Z])/.test(raw)) return "GP03S";
    return null;
  }
  return "";
}

export function eligible(target, item) {
  if (typeof item?.goods_sign !== "string" || !item.goods_sign.trim() ||
      typeof item.goods_name !== "string" || shopId(item) === false ||
      !Number.isSafeInteger(item.min_group_price) || item.min_group_price <= 0 ||
      item.min_group_price > 99999999) return false;
  const raw = item.goods_name.normalize("NFKC").toUpperCase().replace(/1\s*[:/]\s*(144|100|60|48)(?!\d)/g,"1/$1");
  const title = normalize(raw);
  const query = normalize(target.query);
  const text = title + " " + normalize(String(item.goods_desc || ""));
  if (preorderPattern.test(text) || risk.test(text) || variants.test(text) ||
      (item.stock != null && !(Number(item.stock)>0)) ||
      (item.is_onsale != null && Number(item.is_onsale)!==1)) return false;

  // 同一机体在不同等级和比例有独立商品。RG36 海牛与“高达”可能不相邻。
  const grade = target.query.match(/\b(MGEX|MGSD|MG|HG|RG|PG)\b/)?.[1];
  if (grade) {
    if (!gradeMatches(raw,grade) || /国产|大班|长龙|高高|盗版|第三方|非万代|仿万代|平替|兼容|非(?:MG|RG|HG|PG)/.test(text)) return false;
    if (/PG\s+UNLEASHED/.test(raw) && !query.includes("UNLEASHED")) return false;
    if ((title.match(/1\/(?:144|100|60|48)/g)||[]).some(scale=>!query.includes(scale))) return false;
  }
  for (const word of target.query.split(" ")) {
    if (!/^[A-Z]+-[A-Z0-9-]*\d[A-Z0-9-]*$/.test(word)) continue;
    const rest = normalize(item.goods_name.replace(/\s+/g,"#"));
    if (!new RegExp(normalize(word)+"(?![A-Z0-9])").test(rest)) return false;
  }
  if (query.includes("MNPXH04") && /白起|曹仁|敖丙|赵云|佛怒红莲/.test(text)) return false;
  if (query.includes("巴巴托斯") && /天狼|狼王|帝王|第[一二三五六七八]形态/.test(text)) return false;
  if (query.includes("风灵") && /改修|异灵|刻痕/.test(text)) return false;
  const words = target.query.replace(/([一-龥]+)高达/g,"$1 高达");
  const aliases = identityTerms(query, raw);
  return aliases !== null && matches({...target,query:words},title+" "+aliases);
}

// 缺字段与畸形值分别处理，不能将缺失编号当作虚构店铺。
export function shopId(item) {
  const id = item.mall_id;
  if (id == null || id === "") return null;
  if (typeof id === "number" && Number.isSafeInteger(id) && id>0) return String(id);
  if (typeof id === "string" && /^[1-9]\d{0,19}$/.test(id)) return id;
  return false;
}

// 仅对同款、去重且详情一致的报价作比较，保留待核实原因，不推断缺失价格。
export function flagOutliers(rows) {
  const prices = rows.filter(r=>!r.reason).map(r=>r.cents).sort((a,b)=>a-b);
  if (prices.length < 3) return rows;
  const mid = Math.floor(prices.length/2);
  const median = prices.length%2 ? prices[mid] : (prices[mid-1]+prices[mid])/2;
  return rows.map(row=>!row.reason && row.cents < median * 0.65
    ? {reason:"明显低于同款中位价，待复核",title:row.title,referenceCents:row.cents} : row);
}
