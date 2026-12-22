import { hotTopic, modelFocus } from "./model-focus.mjs";

export const dayOf = ms => new Date(ms + 28800000).toISOString().slice(0,10);

// 信号稀疏时保留排序理由。已有平台报价只能表示有供应样本，不能当成销量。
export function rank(kits, signals, day) {
  return kits.map(kit => {
    const s = signals.get(kit.id) || {};
    const topic = hotTopic(kit,day);
    const reasons = [];
    let score = 0;
    function add(n, label) { if (n) { score += n; reasons.push(label); } }
    add(Math.min(45,(s.cabinets||0)*15),"公开展柜");
    add(Math.min(35,(s.posts||0)*10),"关联帖子");
    add(Math.min(40,Math.round(6*Math.log1p(s.sales||0))),"导购月销量");
    add(topic ? 18 : 0, topic?.topic);
    add(s.pinned ? 30 : 0,"固定追踪");
    add(Math.min(10,(s.platforms||0)*3),"平台覆盖");
    add(({MGEX:8,RG:7,MG:6,PG:5,HG:4})[kit.grade]||0,"拼装等级");
    add(modelFocus(kit)?3:0,"机甲或机娘");
    return {kit,score,reasons:reasons.join("、") || "暂无热度信号"};
  }).sort((a,b)=>b.score-a.score || a.kit.id.localeCompare(b.kit.id))
    .map((row,i)=>({...row,position:i+1,tier:i<100?"日":i<1100?"周":"月"}));
}

export function due(last, tier, today) {
  if (!last) return true;
  if (tier==="日") return last<today;
  if (tier==="周") return Date.parse(today)-Date.parse(last)>=7*86400000;
  const date=new Date(last);
  const next=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+2,0));
  next.setUTCDate(Math.min(date.getUTCDate(),next.getUTCDate()));
  return next.toISOString().slice(0,10)<=today;
}

export function quote(product, currency) {
  if(!/^[A-Z]{3}$/.test(currency) || !product.title || /deposit|down payment|balance only|定金|尾款|予約金|残金|頭金|订金|補款|补款/i.test(product.title)) return;
  const variants=product.variants.filter(v=>!(/deposit|balance|installment|定金|尾款|予約金|残金|頭金|订金|部分付款/i.test(v.title)));
  const full=variants.filter(v=>/^全額(?:[（(]予約期間限定[)）])?$/.test(v.title));
  const selected=full.length===1 ? full[0] : product.variants.length===1 ? variants[0] : undefined;
  if(!selected || !Number.isSafeInteger(selected.id) || !/^\d{1,8}(?:\.\d{1,2})?$/.test(selected.price) ||
     !(Number(selected.price)>0) || typeof selected.available!=="boolean") return;
  const presale=/pre[\s-]?order|予約|预售/i.test(product.title+" "+selected.title);
  return {variant:String(selected.id),amount:selected.price,currency,
    state:!selected.available?"不可售标价":presale?"预订全价":"目录标价"};
}

const compact = s=>s.normalize("NFKC").toUpperCase().replace(/[\s·\-]/g,"");
export function domesticQuery(kit) {
  const name=kit.name.normalize("NFKC").trim();
  if(!kit.brand || !name) return;
  return (kit.brand+" "+name.slice(0,75).replace(/\b1\/(?:144|100|60)\b|#\d+ /g,"")).replace(/\s+/g," ").trim();
}

// 仅做候选发现。宁可留下缺口也不从系列名、同机体或相似版本推算价格。
export function sameTitle(kit, title) {
  const text=compact(title), name=compact(kit.name);
  // 例如同一商品列出 CFA-44 和 ADF-01，无法判定展示金额对应哪款。
  if(new Set(title.toUpperCase().match(/[A-Z]{2,5}-\d{2,}[A-Z]*/g)).size>1) return false;
  if (/\d号机[&+和及]\d号机/.test(text)&&!/(套组|套装)/.test(name)) return false;
  if (!kit.brand || !text.includes(compact(kit.brand)) || /未启动|失活|未激活|休眠|单双只可选|多规格可选|预售|预定|预订|订金|定金|尾款|补款|二手|头像|胸像|充电器|充电中心|小夜灯|钥匙扣|鼠标垫|手机壳|展示盒|头雕|改件|补件|散件|配件|适用|水贴|盲盒|随机|拆卖|支架|灯组|代工|代拼服务|喷涂|多款|混售|售罄|无货|下架|改色|高仿|包邮补差|空盒|贴纸|专用|任选|福袋|地台/.test(text)) return false;
  for (const word of ["透明","电镀","限定","金属色","特典","豪华","强袭","异色","套装","套组","双机","组合包","两款","双人","二合一","DX","2.0","VER.KA","全装甲","非凡","完美","扩展","武器包","武斗版","彩透","联名","加强版","黑豹","矛隼"])
    if (text.includes(word)!==name.includes(word)) return false;
  const grade=kit.grade;
  if (["PG","RG","MG","HG","MGEX"].includes(grade)) {
    if(/(?:非|并非|不是|不含|不适用|对比|不同于|区别于|NO|NOT)(?:万代)?(?:RG|MG|PG|HG)|ROBOT魂|METALBUILD|MIA系列|非拼装|成品模型/.test(text)) return false;
    const grades=title.toUpperCase().match(/(?<![A-Z])(?:MGEX|MGSD|PGU|PG|RG|HG|MG)/g) || [];
    if(!grades.includes(grade) || grades.some(g=>g!==grade)) return false;
    const scale=kit.name.match(/1\/(?:144|100|60)/)?.[0] || kit.scale;
    if(scale && [...text.matchAll(/1[/:](144|100|60)(?!\d)/g)].some(m=>"1/"+m[1]!==scale)) return false;
    const core=compact(kit.name.replace(/^(?:MGEX|PG|RG|HG|MG)\s*(?:#\d+\s*)?(?:1\/(?:144|100|60))?\s*/i,""));
    return core.length>=3 && text.includes(core);
  }
  return name.length>=4 && text.includes(name);
}
