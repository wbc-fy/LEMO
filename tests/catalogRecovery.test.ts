import {identities} from "../scripts/lib/catalog-rules.mjs";
import {canonicalMatches} from "../scripts/lib/catalog-prepare.mjs";
import {downloader,productRedirect} from "../scripts/lib/catalog-download.mjs";
import {expect,it,vi} from "vitest";
import {DatabaseSync} from "node:sqlite";
import {advance,catalogPage,catalogRow,findPeer,pendingRows,recover,reviewReason} from "../scripts/lib/catalog-recovery.mjs";
import {normalizeProduct} from "../scripts/lib/catalog-index.mjs";

const now=1800000000000;
it("修复旧游标并从第250页回绕，首页复查保留有效进度",()=>{
  const cursor={page:251,head:now-1};
  expect(catalogPage(cursor,now)).toBe(1);
  expect(advance(cursor,1,100,now)).toEqual([2,0,now]);
  expect(advance({...cursor,page:37},1,100,now)).toEqual([37,0,now]);
  expect(advance(cursor,249,100,now)[0]).toBe(250);
  expect(advance(cursor,250,100,now)).toEqual([1,now+3600000,now-1]);
  expect(advance(cursor,88,99,now)[0]).toBe(1);
});

const code="4573102630575";
function fixture(k="usa"){
  const path=k==="usa"?"0727/8355":"0671/4769/4277";
  return {id:7,handle:"exia",title:"PG Gundam Exia",vendor:"Bandai",product_type:"Gunpla",
    variants:[{id:9,barcode:code,title:"Default Title"}],body_html:"scale: 1/60",
    images:[1,2].map(i=>({src:"https://cdn.shopify.com/s/files/1/"+path+"/products/"+i+".jpg",width:1000,height:900}))};
}
const row=catalogRow("usa",fixture())!;
const hit={resources:{results:{products:[{handle:"exia",url:"https://invalid.example/"}]}}};
it("只跟随登记站的单一精确条码候选，不使用搜索返回的链接",async()=>{
  const lookup=(product:object)=>findPeer(row,code,"kit",async (url:string)=>{
    expect(url.startsWith("https://www.gundamplanet.com/")).toBe(true);
    return JSON.stringify(url.includes("/search/")?hit:{product});
  });
  const p=fixture("kit");
  expect((await lookup(p))?.k).toBe("kit");
  expect(await findPeer(row,code,"usa",async()=>{throw Error("同站") })).toBeUndefined();
  expect(await findPeer(row,"","kit",async (url:string)=>JSON.stringify(url.includes("/search/")?
    hit:{product:{...p,title:p.title+" DX"}}))).toBeUndefined();
  expect(await findPeer(row,code,"kit",async()=>JSON.stringify({resources:{results:{products:[
    {handle:"../wrong"}
  ]}}}))).toBeUndefined();
  expect(await lookup({...p,variants:[{...p.variants[0],barcode:"4006381333931"}]})).toBeUndefined();
  expect(await lookup({...p,body_html:"scale: 1/144"})).toBeUndefined();
  expect(await lookup({...p,body_html:""})).toBeUndefined();
  expect(await lookup({...p,images:p.images.slice(1)})).toBeUndefined();
  expect(await lookup({...p,variants:[...p.variants,...p.variants]})).toBeUndefined();
});

it("永久等待的候选按单品详情补查，成功只回队，不跳过深核",async()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec("CREATE TABLE queue(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER)");
    const p={...fixture(),body_html:"x".repeat(5500)+" scale: 1/60"};
    expect([p].map(normalizeProduct)[0].body).toHaveLength(5200);
    const old=catalogRow("usa",p)!;
    expect(reviewReason(old)).toBe("待补参数");
    db.prepare("INSERT INTO queue VALUES(?,?,?,?,?)").run(old.page,JSON.stringify(old),"待补参数",Number.MAX_SAFE_INTEGER,1);
    const run=(blocked:string[],product:object,at:number)=>recover({db,now:at,limit:2,blocked:new Set(blocked),
      kits:{has:()=>false},failure:()=>{},get:async (url:string)=>JSON.stringify(
        url.includes("/search/")?hit:{product:url.startsWith("https://www.gundamplanet.com/")?fixture("kit"):product})});
    expect((await run(["usa"],p,now)).stats.checked).toBe(0);
    const result=await run([],p,now);
    expect(result.stats).toMatchObject({checked:1,refreshed:1,matched:1});
    expect(db.prepare("SELECT count(*) n FROM queue WHERE next=0 AND reason=''").get()?.n).toBe(2);
    db.exec("UPDATE queue SET reason='待补规格' WHERE page LIKE '%usagundamstore%'");
    expect((await run([],p,now+1000)).stats.checked).toBe(0);
    expect((await run([],{...p,id:555},now+86400000)).stats.refreshed).toBe(0);
    expect(db.prepare("SELECT reason FROM queue WHERE page=?").get(old.page)?.reason).toBe("待补规格");
  }finally{db.close()}
});

it("只允许登记站同款同接口的地区跳转",()=>{
  const original=row.page+".js";
  const safe="/en-us/products/exia.js?country=US";
  expect(productRedirect(original,original,safe)).toBe("https://www.usagundamstore.com"+safe);
  for(const target of ["//other.test/products/exia.js","http://www.usagundamstore.com/products/exia.js",
    "https://a@www.usagundamstore.com/products/exia.js","/products/exia.json","/products/other.js",
    "/products/exia.js?variant=2","/challenge","/account/login","https://["]){
    expect(productRedirect(original,original,target)).toBeUndefined();
  }
  expect(productRedirect("https://unlisted.test/products/exia",original,"/products/exia")).toBeUndefined();
});

it("跳转成环立即停止，限流后同站不再发请求",async()=>{
  const stats={followed:0,rejected:0};
  const get=downloader(stats);
  const fetcher=vi.fn()
    .mockResolvedValueOnce(new Response(null,{status:302,headers:{location:"/en/products/exia"}}))
    .mockResolvedValueOnce(new Response(null,{status:307,headers:{location:row.page}}))
    .mockResolvedValueOnce(new Response(null,{status:429}));
  vi.stubGlobal("fetch",fetcher);
  try{
    await expect(get(row.page)).rejects.toThrow("HTTP 307");
    expect(stats).toEqual({followed:1,rejected:1});
    const host="https://www.gundamplanet.com/products/exia";
    await expect(get(host)).rejects.toThrow("429");
    await expect(get(host+".js")).rejects.toThrow("暂停");
    expect(fetcher).toHaveBeenCalledTimes(3);
  }finally{vi.unstubAllGlobals()}
});

it("旧跳转冷却后轮转补查，备用站唯一命中只回队，不覆盖变更版本",async()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec("CREATE TABLE queue(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER)");
    const add=db.prepare("INSERT INTO queue VALUES(?,?,?,?,?)");
    add.run(row.page,JSON.stringify(row),"www.usagundamstore.com HTTP 302",now,1);
    const other={...row,page:row.page+"2"};
    add.run(other.page,JSON.stringify(other),"www.usagundamstore.com HTTP 307",now+500,1);
    const run=(at:number)=>recover({db,now:at,limit:2,blocked:new Set(),kits:{has:()=>false},failure:()=>{},
      get:async (url:string)=>{
        if(url.startsWith("https://gundam-store.dk/"))return JSON.stringify({resources:{results:{products:[]}}});
        if(url.includes("/search/"))return JSON.stringify(hit);
        const p=fixture();
        if(url.startsWith("https://www.gundamplanet.com/")){
          for(const im of p.images)im.src=im.src.replace("0727/8355","0671/4769/4277");
        }
        return JSON.stringify({product:p});
      }});
    const first=await run(now);
    expect(first.stats).toMatchObject({checked:1,redirects:1,refreshed:1,searches:2,matched:1});
    expect(first.priority.size).toBe(2);
    expect((await run(now+600)).stats).toMatchObject({checked:1,refreshed:0,matched:0});
    expect((await run(now+601)).stats.checked).toBe(0);
  }finally{db.close()}
});

it("旧跳转不挤占普通队列，补查命中在截断前置顶，尚未到期不重试",()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec("CREATE TABLE queue(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER);"+
      "CREATE TABLE revisit(page TEXT PRIMARY KEY,at INTEGER,turn INTEGER)");
    const add=db.prepare("INSERT INTO queue VALUES(?,?,?,?,?)");
    for(let i=0;i<105;i++)add.run(String(i),String(i),"",0,i);
    for(const key of ["a","b","c"])add.run(key,key,"japan-figure.com HTTP 302",0,99);
    db.prepare("INSERT INTO revisit VALUES(?,?,1)").run("a",now+1);
    const pending=pendingRows(db,now,new Set(["0"]),true);
    expect(pending).toHaveLength(97);
    expect(pending[0].row).toBe("0");
    expect(pending.at(-1)?.row).toBe("b");
  }finally{db.close()}
});

it("地区版规范链接必须和实际登记站落地页对应",()=>{
  const page="https://japan-figure.com/products/exia";
  const dest="https://japan-figure.com/en-cn/products/exia";
  expect(canonicalMatches(page,dest,dest)).toBe(true);
  expect(canonicalMatches(page,dest,page)).toBe(true);
  expect(canonicalMatches(page,page,dest)).toBe(false);
  expect(canonicalMatches(page,dest,dest+"-dx")).toBe(false);
  expect(canonicalMatches(page,dest+"-dx",dest+"-dx")).toBe(false);
  expect(canonicalMatches(page,"https://other.test/products/exia","https://other.test/products/exia")).toBe(false);
});

it("万代拼装优先按条码查登记站，已有同码来源页时不以异名再入库",async()=>{
  const db=new DatabaseSync(":memory:");
  try{
    db.exec("CREATE TABLE queue(page TEXT PRIMARY KEY,row TEXT,reason TEXT,next INTEGER,seen INTEGER)");
    db.prepare("INSERT INTO queue VALUES(?,?,?,?,?)").run(row.page,JSON.stringify(row),"等待第二来源",now,1);
    const peer=fixture();
    for(const im of peer.images)im.src=im.src.replace("0727/8355","0268/6179/7421");
    const sourceUrl="https://gundam-store.dk/products/exia";
    const kits=identities([{name:"其他标题",sourceUrl,brand:row.brand}]);
    const result=await recover({db,now,limit:2,blocked:new Set(),kits,failure:()=>{},get:async (url:string)=>{
      if(url===row.page+".json")return JSON.stringify({product:fixture()});
      if(url===sourceUrl+".json")return JSON.stringify({product:peer});
      expect(url.startsWith("https://gundam-store.dk/search/suggest.json?q="+code)).toBe(true);
      return JSON.stringify(hit);
    }});
    expect(result.stats).toMatchObject({checked:1,duplicates:1,matched:0,refreshed:0});
    expect(result.priority.size).toBe(0);
    expect(db.prepare("SELECT reason FROM queue").get()?.reason).toBe("同码来源已入库");
  }finally{db.close()}
});

it("轻采七小时后续翻，深采仍按小时回看首页",()=>{
  const cursor={page:22,head:now};
  expect(catalogPage(cursor,now+7*3600000,true)).toBe(22);
  expect(catalogPage(cursor,now+14*3600000,true)).toBe(1);
  expect(catalogPage(cursor,now+3600000)).toBe(1);
});

it("备用站以名称搜索也不得放过不同条码",async()=>{
  const p=fixture("kit");
  const lookup=()=>findPeer(row,code,"kit",async(url:string)=>{
    if(!url.includes("/search/"))return JSON.stringify({product:p});
    expect(url).toContain(encodeURIComponent(row.name));
    expect(url).toContain("[fields]=title");
    return JSON.stringify(hit);
  },true);
  expect((await lookup())?.k).toBe("kit");
  p.variants[0].barcode="4006381333931";
  expect(await lookup()).toBeUndefined();
});
