import {parseGuide} from "./kit-guides.mjs";
import {parse} from "node-html-parser";
import {dayOf,domesticQuery,due,sameTitle} from "./price-tiers.mjs";

export async function searchCards(get,query,limit=20){
  const html=await get("https://tao.hooos.com/search?w="+encodeURIComponent(query));
  const doc=parse(html);
  if(!doc.querySelector('input[name="w"],a[href^="/goods_"]')||/访问过于频繁|安全验证|请完成验证|滑动验证|访问受限/.test(doc.querySelector("title")?.text||""))
    throw Error("导购页面异常");
  return doc.querySelectorAll('a[href^="/goods_"]').map(a=>({
    path:a.attributes.href,title:a.querySelector("h4")?.text.trim()
  })).filter(x=>x.title&&/^\/goods_[\w-]+\.html$/.test(x.path)).slice(0,limit);
}

// 只在配置抽查时比较原词与缩写词，复用主队列的限速器。
export async function compareQueries({read,save,byId,get,reserved}){
  const rows=read("query-audit.json",[]);
  const plan=read("query-plan.json",[]);
  const cache=new Map();
  async function lookup(query){
    if(!cache.has(query)) cache.set(query,await searchCards(get,query));
    return cache.get(query);
  }
  for(const {kit,query} of plan){
    const model=byId.get(kit);
    if(!model||!query||!domesticQuery(model)||rows.some(r=>r.kit===kit)) continue;
    if(reserved()||cache.size>=40) return;
    const original=domesticQuery(model);
    const before=await lookup(original);
    const after=await lookup(query);
    rows.push({kit,original,query,before,after,at:Date.now()});
    save("query-audit.json",rows);
  }
}


const normalize=s=>s.normalize("NFKC").toUpperCase().replace(/黏/g,"粘").replace(/S\.?H\.?FIGUARTS/g,"SHF");
const tight=s=>normalize(s).replace(/[\s·:：\-]/g,"");
const codes=[
  ["Newage",/^(H\d+[A-Z]*)\b/i,"NA",/NEW\s*AGE|(?<![A-Z])NA(?![A-Z])/],
  ["Fans Toys",/^(FT-\d+[A-Z]*)\b/i,"变形金刚",/FANS\s*TOYS|变形|第三方/],
  ["Magic Square",/^MS-(B\d+[A-Z]*)\b/i,"魔方",/魔方|MAGIC\s*SQUARE/],
  ["Iron Factory",/^(EX-\d+[A-Z]*)\b/i,"铁工厂",/铁工厂|IRON\s*FACTORY/],
  ["暗源 JOYTOY",/\b(JT\d{4,6})\b/i,"暗源",/暗源|JOY\s*TOY/],
  ["X-Transbots",/^(MX-\d+[A-Z]*)\b/i,"X社",/X社|X-?TRANSBOTS/],
  ["Hot Toys",/\b((?:TMS|MMS|VGM)\d{3,4})\b/i,"HT",/HOT\s*TOYS|(?<![A-Z])HT(?![A-Z])/],
  ["摩动核",/\b(MNP-XH\d+[A-Z]*)\b/i,"摩动核",/摩动核/],
  ["SNAA",/\b(SC-\d{3})\b/i,"SNAA",/SNAA/],
];

export function skuMap(rows){
  const map=new Map(),owners=new Map();
  for(const r of rows){
    const sku=r.variants?.length===1?r.variants[0].sku:"";
    if(!/^[A-Z]{2,4}\d{3,4}[A-Z]?$/.test(sku)) continue;
    if(owners.has(sku)&&owners.get(sku)!==r.kit) owners.set(sku,null);
    else owners.set(sku,r.kit);
  }
  for(const [sku,id] of owners) if(id) map.set(id,map.has(id)?null:sku);
  return map;
}

export function retryPlan(kit,skus=new Map()){
  const name=normalize(kit.name);
  for(const [brand,pattern,prefix,brandTest] of codes){
    if(kit.brand!==brand) continue;
    const code=name.match(pattern)?.[1];
    if(code) return {type:"编号",query:prefix+" "+code,code,brandTest};
  }
  if(kit.brand==="寿屋"&&skus.get(kit.id)){
    const code=skus.get(kit.id);
    return {type:"厂商货号",query:"寿屋 "+code,code,brandTest:/寿屋|壽屋|KOTOBUKIYA/};
  }
  if(kit.brand.startsWith("Good Smile")&&name.startsWith("粘土人 ")){
    const number=name.match(/^粘土人 (?:BASIC )?(\d{3,4})(?:\s|$)/)?.[1];
    const person=name.split(/\s+/).at(-1);
    if(number) return {type:"粘土人编号",query:"粘土人 "+number,code:number};
    if(person.length>=3&&/[\u4e00-\u9fff]/.test(person)) return {type:"粘土人",query:"粘土人 "+person};
  }
  if(kit.brand==="万代"&&["MGEX","HG","MG","PG","RG"].includes(kit.grade)){
    const core=name.replace(/^(?:MGEX|HG|MG|PG|RG)\s*(?:#\d+\s*)?(?:1\/\d+\s*)?(?:HGUC\s*)?(?:#?\d{3}\s+)?/,"")
      .replace(/\s+(?:HGUC\s+)?[A-Z]{1,6}-[\dA-Z-]+(?:\/[A-Z])?\s*$/,"").trim();
    if(core.length>=3&&/[\u4e00-\u9fff]/.test(core)) return {type:"等级与机体",query:"万代 "+kit.grade+" "+core,core};
  }
  if(kit.brand==="万代"&&name.startsWith("SHF ")){
    const rest=name.slice(4).replace(/真骨(?:雕|彫)(?:製法|制法)?/,"真骨雕");
    return {type:"SHF",query:"万代 SHF "+rest,core:rest};
  }
  if(kit.brand==="暗源 JOYTOY"&&/[\u4e00-\u9fff]/.test(name)){
    return {type:"暗源",query:"暗源 "+name.replace(/^(?:战锤\s*40K|荷鲁斯之乱|暗源)\s*/,"")};
  }
  if(kit.brand.startsWith("Good Smile")&&/[\u4e00-\u9fff]/.test(name)) return {type:"GSC",query:"GSC "+name};
}

const unsafe=/散卖|机甲贴|专属|通用|兼容|周边|套件|补色|面雕|版件|零件|贴花|适配|重涂|复刻版|改造|加工|胸部|支撑架|扩展包|升级件|单双只可选|多规格可选|预定|预售|预订|订金|定金|尾款|补款|二手|散件|配件|先行|改件|头雕|补件|改色|水贴|贴纸|支架|展示盒|展示架|代工|灯组|充电|夜灯|适用|专用|随机|盲盒|拆卖|任选|多款|混售|散货|瑕疵|售罄|无货|下架|高仿|盗版|国产版|非万代|非正版|空盒|断路器|福袋|运费|补差|套组|全套|拼单|收纳|武器包|替换|特效件|升级包|手型|服装|娃衣|素体|展示柜|场景件|地台|保护盒|卡套|钥匙扣|抱枕|立牌|海报|徽章|定制|翻模|修复件/;
export function retryMatch(kit,plan,title){
  if(!plan||!title) return false;
  const text=normalize(title),name=tight(kit.name);
  if(unsafe.test(text)||new Set(text.match(/[A-Z]{2,5}-\d{2,}[A-Z]*/g)).size>1) return false;
  for(const term of ["武斗版","未启动","限定","透明","豪华","典藏","套装","电镀","特典","金属色","战损","异色","联名","改修","最终决战","觉醒","帝王","升级版","2.0","3.0","DX","BASIC","盔甲","胸像"])
    if(text.includes(term)!==name.includes(term)) return false;
  if(plan.code){
    if(plan.type==="粘土人编号"){
      if(!/GSC|GOOD\s*SMILE|良笑|好微笑/.test(text)||!text.includes("粘土人")||/粘土娃|粘土人偶|娃头/.test(text))return false;
      const numbers=text.match(/(?<![A-Z0-9])\d{3,4}(?![A-Z0-9])/g)||[];
      return numbers.length>0&&numbers.every(x=>x===plan.code);
    }
    if(!plan.brandTest.test(text)) return false;
    if(plan.type==="厂商货号"&&new Set(text.match(/(?<![A-Z])[A-Z]{2,4}[- ]?\d{3,4}[A-Z]?/g)?.map(tight)).size>1)return false;
    const prefix=plan.code.match(/^[A-Z]+(?:-[A-Z]+)?/)[0];
    const found=text.match(new RegExp("(?<![A-Z0-9])"+prefix+"[- ]?\\d+[A-Z]*(?![A-Z0-9])","g"))||[];
    return found.length>0&&found.every(x=>tight(x)===tight(plan.code))&&!/\d\s*[/+、&]\s*\d{2,}/.test(text.replace(/1\/\d+/g,""));
  }
  if(plan.type==="等级与机体"){
    // 吉姆 II 与吉姆狙击型 II 等会共享连续短名，另核对派生型与系列。
    for(const pattern of [/炮击型/,/弧光/,/狙击型|狙击手/,/高达G跨|GQUU|夸克斯|(?<![A-Z])GQ(?![A-Z])/,
      /GP01FB|宇宙型/,/TYPEC|里歇尔C型/,/MK(?:II|2)|马克兔/,/HINU|HIΝ|海牛/,/红异端改|红色机改|P02KAI/,
      /GNHW/,/光翼版/,/重装型/,/全装备/,/改良型/,/突击型/,/高机动型/,/陆战型/,/水中型/])
      if(pattern.test(tight(text))!==pattern.test(name))return false;
    const expected=kit.name.match(/\b[A-Z]{1,6}-\d[\w-]*$/i)?.[0];
    if(expected&&[...text.matchAll(/\b[A-Z]{1,6}-\d[\w-]*/g)].some(m=>tight(m[0])!==tight(expected))) return false;
    return sameTitle({...kit,scale:kit.name.match(/1\/(?:144|100|60)/)?.[0]||kit.scale,name:kit.grade+" "+plan.core},title);
  }
  if(plan.type==="SHF") {
    const suffix=tight(text).split(tight(plan.core))[1];
    return suffix!==undefined&&/^(?:可动|手办|模型|人偶|玩具|现货|正品|成品|全新|日版|万代|SHF|版|包邮)*$/.test(suffix)
      &&sameTitle({...kit,name:"SHF "+plan.core},text);
  }
  if(plan.type==="暗源") return sameTitle({...kit,brand:"暗源"},text.replace(/JOY\s*TOY/g,"暗源"));
  return sameTitle({...kit,brand:"GSC",name:normalize(kit.name)},text.replace(/GOOD\s*SMILE(?:\s*ARTS\s*SHANGHAI)?|良笑|好微笑/g,"GSC"));
}

// 独立的一次性换词清单。查询词只负责发现，不能替代原型号或厂商编号。
export function alternatePlan(kit,skus,query){
  if(typeof query!=="string"||!query.trim()||query.length>80||/[\x00-\x1f]/.test(query))return;
  const base=retryPlan(kit,skus);
  if([domesticQuery(kit),base?.query].some(q=>q&&normalize(q.trim())===normalize(query.trim())))return;
  return {...(base||{type:"原名"}),query:query.trim(),alternate:true};
}
export function acceptedCandidate(kit,plan,title,cents){
  return Number.isSafeInteger(cents)&&cents>=2500&&candidateTitle(kit,plan,title);
}
function candidateTitle(kit,plan,title){
  if(!plan||!title)return false;
  if(/五条悟.*虎杖悠仁|虎杖悠仁.*五条悟|大班模型|猛虎模型|高高模型|翻模|非万代|仿版|补差价/.test(title))return false;
  if(plan.type==="原名")return !unsafe.test(normalize(title))&&sameTitle(kit,title);
  return retryMatch(kit,plan,title);
}

// 回查只复用同一查询的当日搜索结果。详情必须重新核对，不从搜索卡片取价。
export async function retryMissing({read,save,get,reserved,order,state,today,limit,skus,alternate=false}){
  const audit=new Map(read("query-audit.json",[]).map(x=>[x.kit,x]));
  const filename=alternate?"alternate-records.json":"retry-records.json";
  const found=read(filename,[]);
  const other=read(alternate?"retry-records.json":"alternate-records.json",[]);
  const terms=new Map(alternate?read("跨站补采清单.json",[]).map(x=>[x.kit,x.q]):[]);
  const last=new Map(found.map(x=>[x.kit,x.day]));
  const done=new Set();
  const pinned=new Map(Object.entries(state.domestic).filter(([,r])=>r.pin).map(([id,r])=>[r.pin.url,id]));
  for(const r of [...read("国内补采候选.json",[]),...[...found,...other].filter(x=>!x.reason&&x.referenceCents>=2500)]){
    if(r.kind==="百科起价") continue;
    pinned.set(r.url||r.source,r.kit);
    if(alternate||r.day===today||(!r.day&&new Date(r.at+28800000).toISOString().startsWith(today))) done.add(r.kit);
  }
  const queue=[];
  const unique=new Map();
  for(const {kit,tier} of order){
    const plan=alternate?alternatePlan(kit,skus,terms.get(kit.id)):retryPlan(kit,skus);

    if(!plan) continue;
    const key=plan.query;
    unique.set(key,(unique.get(key)||0)+1);
    if(!state.domestic[kit.id]||(!alternate&&state.domestic[kit.id].pin)||done.has(kit.id)||key===domesticQuery(kit))continue;
    if(alternate&&state.domestic[kit.id].pin&&!state.domestic[kit.id].lowPrice)continue;
    if(alternate?last.has(kit.id):!due(last.get(kit.id),tier,today))continue;
    queue.push({kit,plan});
  }
  const eligible=queue.filter(x=>unique.get(x.plan.query)===1);
  const priority=({kit,plan})=>audit.has(kit.id)?0:plan.type==="粘土人编号"?1:
    plan.type==="等级与机体"?2:plan.type==="编号"?3:plan.type==="厂商货号"?4:5;
  eligible.sort((a,b)=>priority(a)-priority(b));
  for(const {kit,plan} of eligible.slice(0,limit)){
    if(reserved()||dayOf(Date.now())!==today) return false;
    const prior=audit.get(kit.id);
    const cards=prior?.query===plan.query&&dayOf(prior.at)===today&&Date.now()-prior.at<3600000?prior.after:await searchCards(get,plan.query);
    let reason=cards.length?"标题未通过":"搜索无商品";
    let hits=0,result={};
    for(const card of cards){
      if(!candidateTitle(kit,plan,card.title)||!/^\/goods_[\w-]+\.html$/.test(card.path))continue;
      const url="https://tao.hooos.com"+card.path;
      if(pinned.has(url)&&pinned.get(url)!==kit.id) continue;
      if(hits>=2) break;
      if(reserved()) return false;
      hits++;
      let html;
      try {html=await get(url);}
      catch(e){
        if(e.message!=="HTTP 404"||e.retryMs) throw e;
        reason="商品已下架";continue;
      }
      const body=parse(html).querySelector("article [info]");
      if(!body&&/安全验证|滑动验证|访问过于频繁|访问受限/.test(html))throw Error("导购验证页");
      const fields=body?.querySelectorAll("p i").map(x=>x.text.trim())||[];
      const field=label=>fields.find(x=>x.startsWith(label))?.slice(3).trim();
      const data=parseGuide(null,html,{title:card.title,shop:field("店铺："),mall:field("商城：")});
      if(data.reason){reason=data.reason;continue;}
      if(!acceptedCandidate(kit,plan,data.title,data.referenceCents)){reason="低价或混款待核";continue;}
      result={...data,url};pinned.set(url,kit.id);reason=undefined;break;
    }
    if(dayOf(Date.now())!==today)return false;
    found.push({day:today,kit:kit.id,at:Date.now(),query:plan.query,type:plan.type,cards:cards.length,hits,reason,...result});
    save(filename,found);
    console.log(alternate?"换词":"补查",kit.name,reason||result.referenceCents);
  }
  return eligible.length>limit;
}
// 只采信登记页本体的独立人民币字段，现货与资料定价分别入账。
export function catalogCny(kit,row){
  if(!kit||kit.sourceUrl!==row.url||!/^https:\/\/www\.hpoi\.net\/hobby\/\d+$/.test(row.url)
    ||!row.title||tight(row.title)!==tight(kit.name)) return [];
  const prices=[];
  const list=/^(\d+(?:\.\d{1,2})?)人民币$/.exec(row.list)?.[1];
  if(Number(list)>0) prices.push(["资料定价",list]);
  const stock=(row.offer||[]).filter(x=>x.startsWith("淘宝现货"));
  const amount=stock.length===1?/^淘宝现货\s+(\d+(?:\.\d{1,2})?)元(?:包邮)?$/.exec(stock[0])?.[1]:null;
  if(Number(amount)>0) prices.push(["资料页现货标价",amount]);
  return prices;
}
