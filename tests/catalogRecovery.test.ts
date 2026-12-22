import {expect,it} from "vitest";
import {DatabaseSync} from "node:sqlite";
import {advance,catalogPage,catalogRow,findPeer,recover,reviewReason} from "../scripts/lib/catalog-recovery.mjs";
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
