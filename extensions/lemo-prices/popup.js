const el=id=>document.getElementById(id);
const form=document.querySelector("form");
const markets={taobao:"淘宝",jd:"京东",pinduoduo:"拼多多"};
let tabId, draft, catalog=[];
const normalize=s=>s.normalize("NFKC").toLowerCase().replace(/[\s·-]/g,"");
const text=id=>el(id).value.trim();
const message=s=>{el("status").textContent=s;};

async function catalogLoad() {
  const fields="id,name,brand,grade,scale,version,productNo,aliases,jan,englishName";
  const records=[];
  for(let page=1;page<=20;page++){
    const res=await fetch("https://api.lemo67.com/api/collections/kits/records?sort=id&perPage=500&fields="+fields+"&page="+page,
      {credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!res.ok) throw Error();
    const data=await res.json();
    for (const k of data.items) records.push({id:k.id,terms:normalize(Object.values(k).join(" ")),
      label:[k.brand,k.scale,k.name,k.version && !k.name.includes(k.version) ? k.version : "",k.productNo].filter(Boolean).join(" · ")});
    if(page>=data.totalPages) break;
  }
  catalog=records;
  search();
}
function siteKit(input){
  if(/^kit:[a-z0-9]{15}$/.test(input)) return input;
  if(!input.startsWith("https://lemo67.net/tags?")) return "";
  const params=new URL(input).searchParams;
  const ref=params.get("value");
  return params.get("type")==="kit" && params.getAll("value").length===1 &&
    params.getAll("type").length===1 && /^kit:[a-z0-9]{15}$/.test(ref) ? ref : "";
}
function resetLink(){
  el("reviewLink").hidden=true;
  el("link").value="";
}
function search(){
  resetLink();
  const input=text("query");
  const id=input.match(/^(?:https:\/\/lemo67\.com\/kits\/)?([a-z0-9]{15})(?:[/?#].*)?$/)?.[1];
  const terms=input.split(/\s+/).map(normalize);
  const ref=siteKit(input);
  const results=ref ? [{id:ref,label:"国际站核对 · "+ref}] : input && !input.startsWith("kit:") && !input.startsWith("https://lemo67.net/") ? catalog.filter(k=>id?k.id===id:terms.every(t=>k.terms.includes(t))).slice(0,40) : [];
  if(id && !results.length) results.push({id,label:"去乐模核对档案 · "+id});
  el("kit").replaceChildren(new Option(results.length?"请选择对应版本":input?"无匹配，请改用档案链接":"请先搜索并选择模型",""));
  for(const k of results) el("kit").add(new Option(k.label,k.id));
  el("selected").textContent="";
}
function updateKind(){
  el("shipRow").hidden=!text("kind") || text("kind")==="stock";
}
async function capture(){
  form.hidden=true;
  form.reset();
  el("error").textContent="";
  el("read").disabled=true;
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    tabId=tab.id;
    draft=await chrome.tabs.sendMessage(tabId,{type:"lemo.read"});
    if(draft.error){message(draft.error);return;}
    el("product").textContent=markets[draft.platform]+" · "+draft.title;
    el("shop").value=draft.shop;
    el("variant").value=draft.option;
    el("sku").value=draft.sku;
    el("amount").value=draft.amount;
    el("ship").value=draft.ship;
    el("kind").querySelector('[value="stock"]').disabled=draft.pre;
    el("kind").value=draft.kind;
    updateKind();
    search();
    message((draft.pre?"检测到预订信息，已禁用现货。":"")+(draft.amount?"请核实页面标价和规格。":"未识别唯一无条件价格，请按页面手动核对。"));
    form.hidden=false;
    if(!catalog.length) await catalogLoad().catch(()=>{el("query").placeholder="目录暂不可用，请粘贴乐模档案链接";});
  } catch {message("请打开淘宝、京东或拼多多商品详情页，选择规格后再试。首次安装后需刷新商品页。");}
  finally {el("read").disabled=false;}
}
async function proceed(save){
  if(!form.reportValidity()) return;
  const cents=Math.round(Number(text("amount"))*100);
  if(!cents || !text("shop") || !text("variant")) {el("error").textContent="请填写店铺、完整规格和有效金额。";return;}
  const live=await chrome.tabs.sendMessage(tabId,{type:"lemo.read"}).catch(()=>null);
  if(JSON.stringify(live)!==JSON.stringify(draft)) {
    el("error").textContent="页面或规格已变化，请重新读取。";return;
  }
  const {platform,item,title,tmall}=draft;
  const kind=text("kind");
  const data={kit:text("kit"),platform,item,tmall,title,shop:text("shop"),variant:text("variant"),
    sku:text("sku"),kind,cents,ship:kind==="stock"?"":text("ship"),captured:Date.now()};
  const json=JSON.stringify(data);
  if(save){
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([json],{type:"application/json"}));
    link.download="lemo-"+platform+"-"+item+".json";
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
  }else if(siteKit(data.kit)){
    // 国际登录仅在当前标签页有效。不读取标签页、凭据或征求新权限。
    el("link").value="https://lemo67.net/tags?type=kit&value="+encodeURIComponent(data.kit)+"#quote="+encodeURIComponent(json);
    el("reviewLink").hidden=false;
    el("link").select();
  }else if(/^[a-z0-9]{15}$/.test(data.kit)){
    await chrome.tabs.create({url:"https://lemo67.com/kits/"+data.kit+"#quote="+encodeURIComponent(json)});
  }
}
form.oninput=resetLink;
el("link").onclick=()=>el("link").select();
el("query").oninput=search;
el("kit").onchange=()=>{el("selected").textContent=text("kit")?el("kit").selectedOptions[0].text:"";};
el("kind").onchange=updateKind;
el("read").onclick=capture;
el("save").onclick=()=>proceed(true);
form.onsubmit=e=>{e.preventDefault();void proceed(false);};
void capture();
