import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import * as discovery from "@/lib/searchDiscovery.server";
import { POST as search } from "@/app/api/search/kits/route";
import { POST } from "@/app/api/search/discover/route";
import { GET } from "@/app/api/kits/similar/route";
import { defineTag, resolveTags } from "@/lib/kitTags/model";
import { similarCatalog } from "@/lib/siteDiscovery.server";
import { recommendations } from "@/lib/kitLooks.server";
import { decodeVector } from "@/lib/knowledge/clip";
import { kitSearchText } from "@/lib/kitMatching";
import { collectionSide, nextSide, pbSide } from "@lemo/api-client/site-routing";
import { discover } from "@/lib/api/kits/discover";

const state = vi.hoisted(()=>({ token:"lweb_owner", paired:true, shared:vi.fn(), kits:vi.fn() }));
vi.mock("@/lib/api/core/site-routing", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api/core/site-routing")>(),
  get sharedAccount(){return state.paired;},
  configuredRoutes:()=>state.paired ? {
    pb:{site:"https://pb.site.invalid",tools:"https://pb.tools.invalid"},
    web:{site:"https://site.invalid",tools:"https://tools.invalid"},
  }:null,
}));
vi.mock("@/lib/kitIndex.server",()=>({kitIndex:state.shared}));
vi.mock("@/lib/pocketbase",()=>({pb:()=>({ authStore:{token:state.token} })}));
vi.mock("@/lib/api/kits/search",()=>({kitsByIds:state.kits}));
const id="sitefixture0001";
const text = "白发机娘";
const authorized = {Authorization:"Bearer lweb_owner"};
const payload = JSON.stringify([{tagId:defineTag("白发").tagId,scope:"intrinsic",polarity:"present"}]);
const rows=["甲厂","乙厂","丙厂"].map((brand,i)=>({
  id:"sitefixture000"+(i+1), title:"原创机娘"+i, brand, productType:"拼装",
  review:{edition:"a",head:"b",payload:i===0?payload:"[]"}, photo:["portrait_"+i+".jpeg"],
}));
async function picture(color:string) {
  return sharp({create:{width:55,height:70,channels:3,background:color}}).jpeg().toBuffer();
}
async function request(query:string|Buffer, guest=false) {
  const plain = typeof query==="string";
  const headers = {"Content-Type":plain?"application/json":"image/jpeg", ...(!guest ? authorized : {})};
  return POST(new Request("https://site.invalid/api/search/discover",{
    method:"POST",headers,body:plain?JSON.stringify({text:query}):new Uint8Array(query),
  }));
}

beforeEach(()=>{
  state.paired=true;
  state.token="lweb_owner";
  state.shared.mockReset();
  const kit = {id,name:"白发机娘",brand:"同号厂"};
  state.shared.mockResolvedValue({results:new Map(), entries:[{kit,text:kitSearchText(kit)}],
    looks:new Map([[id,{...kit,kind:"机娘",files:[],key:"a",tags:resolveTags(id,"a",[])}]])});
  vi.stubEnv("LEMO_PB_SERVER_URL","https://pb.site.invalid");
  vi.stubEnv("LEMO_SYNC_DIR","unused-catalog-visual-fixture");
  vi.stubEnv("LEMO_CLIP_PORT","");
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});

it("标签管理和收录留在本站，PB 标签接口仍依目录权限路由",()=>{
  expect(nextSide("/api/kit-tags?q=test")).toBe("site");
  expect(collectionSide("kit_requests")).toBe("site");
  expect(pbSide("/api/lemo/kit-tags")).toBe("tools");
  expect(pbSide("/api/lemo/kit-tags",undefined,true)).toBe("site");
});

it("国际站图片和描述只提交本站，并拒绝同账号换票前的迟到响应",async()=>{
  expect(nextSide("/api/search/discover")).toBe("site");
  const send=vi.fn(async (url:string,init:RequestInit)=>{
    expect(url).toBe("/api/search/discover");
    expect(init.headers).toMatchObject(authorized);
    expect(init.redirect).toBe("error");
    return Response.json({mode:"text",hits:[{id:"kit:"+id,reasons:["白发"]}]});
  });
  vi.stubGlobal("fetch",send);
  state.kits.mockResolvedValueOnce([{id:"kit:"+id,name:"样机"}]);
  expect((await discover(text,new AbortController().signal)).items[0].kit.id).toBe("kit:"+id);
  expect(send.mock.calls[0][1].body).toBe(JSON.stringify({text}));
  state.kits.mockImplementationOnce(async()=>{state.token="lweb_replaced";return [];});
  await expect(discover(new Blob(["图"]),new AbortController().signal)).rejects.toThrow("账号已变化");
  expect(send.mock.calls[1][1].body).toBeInstanceOf(Blob);
  state.token="lweb_owner";
  state.kits.mockResolvedValueOnce([]);
  expect(await discover(text,new AbortController().signal)).toMatchObject({partial:true,items:[]});
});

it("完整站在授权快照内按核验特征检索，不覆盖共享库同号档案，撤权后保留共享结果",async()=>{
  const api = vi.fn(async (url:string,init:RequestInit)=>{
    expect(url).toBe("https://pb.site.invalid/api/lemo/site-kits?catalog=1&tags=1&page=1");
    expect(init.headers).toEqual(authorized);
    expect(init.body).toBeUndefined();
    return Response.json({items:rows,more:false,revision:"a"});
  });
  vi.stubGlobal("fetch",api);
  const result = await (await request(text)).json();
  expect(result.hits.map((hit:{id:string})=>hit.id).sort()).toEqual(["kit:"+id,id]);
  api.mockResolvedValueOnce(new Response(null,{status:403}));
  const denied=await (await request(text)).json();
  expect(denied.partial).toBe(true);
  expect(denied.hits.map((hit:{id:string})=>hit.id)).toEqual([id]);
  expect((await (await request(text,true)).json()).hits).toHaveLength(1);
  state.paired=false;
  expect((await (await request(text)).json()).hits).toHaveLength(1);
  expect(api).toHaveBeenCalledTimes(2);
});

it("图搜和跨品牌推荐共享本站网格，未授权图片和已下架型号不会命中，也不返回图库和特征",async()=>{
  const red=await picture("red"), blue=await picture("blue");
  let visible=rows;
  const calls:string[]=[];
  vi.stubGlobal("fetch",async (url:string,init:RequestInit)=>{
    calls.push(url);
    expect(new URL(url).origin).toBe("https://pb.site.invalid");
    expect(init.headers).toEqual(authorized);
    expect(init.redirect).toBe("error");
    expect(init.body).toBeUndefined();
    if(url.includes("/api/lemo/site-kits?")) return Response.json({items:visible,more:false,revision:"b"});
    expect(url).toContain("?siteCatalog=1&thumb=640x0");
    return new Response(new Uint8Array(url.includes("portrait_2")?blue:red),{headers:{"content-type":"image/jpeg"}});
  });
  const response=await request(red);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const result=await response.json();
  expect(result.mode).toBe("grid");
  expect(result.hits.map((row:{id:string})=>row.id)).toEqual(["kit:"+id,"kit:sitefixture0002"]);
  const similar=()=>GET(new Request("https://site.invalid/api/kits/similar?id=kit%3A"+id,{headers:authorized}));
  const match=await (await similar()).json();
  expect(match.items.map((row:{id:string})=>row.id)).toEqual(["kit:sitefixture0002"]);
  expect(JSON.stringify(match)).not.toMatch(/portrait_|lweb_|vector|grid|files/);
  expect(calls.filter(url=>url.includes("/files/"))).toHaveLength(3);
  visible=rows.slice(1);
  expect((await similar()).status).toBe(404);
  state.paired=false;
  expect((await similar()).status).toBe(404);
});

it("共享索引暂时离线时，原始描述与无向量的多视角图搜仍返回授权型号",async()=>{
  state.shared.mockRejectedValue(new Error("未部署共享索引"));
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  const images = [await picture("white"),png];
  const fixture={...rows[0],title:"仅本站联验型号",photo:["other.jpeg","gallery.png"]};
  const get=vi.fn(async(url:string)=>{
    if (url.includes("site-kits?")) return Response.json({items:[fixture],more:false,revision:"x"});
    const image = images[Number(url.includes("gallery.png"))];
    return new Response(new Uint8Array(image),{headers:{"content-type":image===png?"image/png":"image/jpeg"}});
  });
  vi.stubGlobal("fetch",get);
  const info=await (await request("仅本站联验型号")).json();
  expect(info.hits[0]?.id).toBe("kit:"+id);
  expect(info.partial).toBe(true);
  expect(get).toHaveBeenCalledTimes(1);
  const jpeg=await picture("black");
  const matches=await (await request(jpeg)).json();
  expect(matches.hits.map((h:{id:string})=>h.id)).toEqual(["kit:"+id]);
  expect(matches.mode).toBe("grid");
});

it("冷图按请求限额加载并校验图库版本，撤图后不沿用中途生成的特征",async()=>{
  const many=Array.from({length:28},(_,i)=>({...rows[0],id:String(i).padStart(15,"0"),photo:["limit.jpeg"]}));
  const blue=await picture("blue");
  let count=0;
  const get=vi.fn(async(url:string)=>{
    if (url.includes("site-kits?")) return Response.json({items:many,more:false,revision:url.includes("revision=")?"new":"old"});
    count++;
    return new Response(new Uint8Array(blue),{headers:{"content-type":"image/jpeg"}});
  });
  vi.stubGlobal("fetch",get);
  expect((await request(blue)).status).toBe(503);
  expect(count).toBe(18);
});

it("连续十八张坏图不会挡住后续图片，恢复的旧图仍能参与匹配",async()=>{
  const many=Array.from({length:19},(_,i)=>({...rows[0],id:String(i).padStart(15,"0"),photo:["retry.jpeg"]}));
  const green=await picture("green");
  let count=0;
  vi.stubGlobal("fetch",async(url:string)=>{
    if (url.includes("site-kits?")) return Response.json({items:many,more:false,revision:"v1"});
    if (++count<=18) return new Response(null,{status:404});
    if (count===19) expect(url).toContain("/"+many[18].id+"/");
    return new Response(new Uint8Array(green),{headers:{"content-type":"image/jpeg"}});
  });
  expect((await request(green)).status).toBe(503);
  expect(count).toBe(18);
  const result=await (await request(green)).json();
  expect(result.partial).toBe(true);
  expect(count).toBe(36);
  expect(result.hits.some((hit:{id:string})=>hit.id==="kit:"+many[0].id)).toBe(true);
  expect((await (await request(green)).json()).partial).toBeUndefined();
  expect(count).toBe(37);
});

it("仅授权图库可用时，语义检索能用本机向量找到无文字特征的型号，撤图即失效",async()=>{
  vi.stubEnv("LEMO_CLIP_PORT","18436");
  const green=await picture("green");
  let photo=["semantic.jpeg"];
  const calls:string[]=[];
  vi.stubGlobal("fetch",async(url:string,init:RequestInit)=>{
    if(url==="http://127.0.0.1:18436/encode") {
      expect(init.redirect).toBe("error");
      expect(init.headers).toEqual({"Content-Type":"application/json"});
      const data=JSON.parse(String(init.body));
      calls.push(data.image?"image":data.text);
      return Response.json({model:"36e679e65c2a2fead755ae21162091293ad37834",vector:Buffer.alloc(512,1).toString("base64")});
    }
    expect(new URL(url).origin).toBe("https://pb.site.invalid");
    expect(init.headers).toEqual(authorized);
    if (url.includes("site-kits?")) return Response.json({items:[{...rows[1],photo}],more:false,revision:"v1"});
    return new Response(new Uint8Array(green),{headers:{"content-type":"image/jpeg"}});
  });
  const result=await (await request("白发")).json();
  expect(result.hits).toContainEqual({id:"kit:"+rows[1].id,reasons:["图文相似"]});
  expect(calls).toEqual(["image","白发"]);
  photo=[];
  const hidden=await (await request("白发")).json();
  expect(hidden.hits.map((h:{id:string})=>h.id)).toEqual([id]);
});

it("同编号的两站型号按两类核验特征双向推荐，同厂排除，撤权不污染共享快照",async()=>{
  const payload=JSON.stringify(["白发","红瞳"].map(label=>({tagId:defineTag(label).tagId,scope:"intrinsic",polarity:"present"})));
  const review={edition:"a",head:"b",payload};
  const tags=resolveTags(id,"a",[],{kit:id,...review});
  const shared=new Map([[id,{id,name:"共享机娘",kind:"机娘",brand:"乙厂",key:"a",files:[],tags}]]);
  state.shared.mockResolvedValue({entries:[],looks:shared});
  const visible=rows.slice(0,2).map(row=>({...row,photo:[],review}));
  const api=vi.fn(async()=>Response.json({items:visible,more:false,revision:"a"}));
  vi.stubGlobal("fetch",api);
  const similar=async(source:string)=> (await GET(new Request("https://site.invalid/api/kits/similar?id="+encodeURIComponent(source),{headers:authorized}))).json();
  const fromShared=await similar(id);
  expect(fromShared.items.map((row:{id:string})=>row.id)).toEqual(["kit:"+id]);
  const fromSite=await similar("kit:"+id);
  expect(fromSite.items.map((row:{id:string})=>row.id)).toContain(id);
  api.mockResolvedValueOnce(new Response(null,{status:403}));
  expect(await similar(id)).toMatchObject({items:[],partial:true});
  expect(shared.size).toBe(1);
});

it("公开档案只有向量时仍能匹配本站图库，异构特征不能当作同一张图",()=>{
  const local="kit:"+id;
  const other="kit:"+rows[1].id;
  const vector=decodeVector(Buffer.alloc(512,1).toString("base64"))!;
  const looks=new Map([id,local,other].map((key,i)=>[key,{
    id:key,key,name:"机娘",kind:"机娘",brand:rows[i].brand,files:[key],tags:resolveTags(key,"a",[]),
  }]));
  const catalog={index:{entries:[],looks},partial:undefined,
    bank:new Map([[id,vector],[local,vector]]),grids:new Map([[other,Buffer.alloc(192,0)]])};
  expect(similarCatalog(id,catalog).map(hit=>hit.id)).toEqual([local]);
  expect(similarCatalog(local,catalog).map(hit=>hit.id)).toEqual([id]);
});

it("图像匹配后单侧详情失败，保留匹配理由并明确可重试",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({mode:"image",hits:[
    {id,reasons:["甲"]},{id:"kit:"+id,reasons:["乙"]},
  ]})));
  state.kits.mockImplementationOnce(async (_keys,options)=>{
    options.onPartial();
    return [{id:"kit:"+id,name:"本站"}];
  });
  expect(await discover(new Blob(["图"]),new AbortController().signal)).toEqual({
    mode:"image",partial:true,items:[{kit:{id:"kit:"+id,name:"本站"},reasons:["乙"]}],
  });
});

it("文字检索先合并授权范围，公开缓存不保留专属命中，撤权、游客和国内版只见公开款",async()=>{
  const index = await state.shared();
  index.results = new Map();
  const api = vi.fn(async (url:string,init:RequestInit)=>{
    expect(url).toBe("https://pb.site.invalid/api/lemo/site-kits?catalog=1&tags=1&page=1");
    expect(init.headers).toEqual(authorized);
    return Response.json({items:[{...rows[0],title:text}],more:false,revision:"a"});
  });
  vi.stubGlobal("fetch",api);
  const run = (guest=false) => search(new Request("https://site.invalid/api/search/kits",{
    method:"POST",headers:guest ? {} : authorized,
    body:JSON.stringify({page:1,view:"library",keyword:text,brand:"",grade:"",scale:""}),
  }));
  const response = await run();
  expect(response.headers.get("cache-control")).toContain("no-store");
  const result = await response.json();
  expect(result.scoped).toBe(true);
  expect(result.facets.map((row:{id:string})=>row.id).sort()).toEqual(["kit:"+id,id]);
  expect(index.results.size).toBe(0);
  expect(index.entries).toHaveLength(1);
  api.mockResolvedValueOnce(new Response(null,{status:403}));
  const denied = await (await run()).json();
  expect(denied.partial).toBe(true);
  expect(denied.facets).toEqual([expect.objectContaining({id})]);
  expect((await (await run(true)).json()).facets).toHaveLength(1);
  state.paired=false;
  expect((await (await run()).json()).facets).toHaveLength(1);
  expect(api).toHaveBeenCalledTimes(2);
});

it("相同公开池缺少向量和标签时，两条接口路径按同一色差边界排序，换图库后缓存失效", async () => {
  const looks = new Map(rows.map(({ id, brand }) => [id, {
    id, key:id, name:text, kind:"机娘", brand, files:[id], tags:resolveTags(id, "a", []),
  }]));
  state.shared.mockResolvedValue({entries:[], looks});
  const api = vi.fn(async () => Response.json({items:[], more:false, revision:"a"}));
  vi.stubGlobal("fetch", api);
  const grid = vi.spyOn(discovery, "gridIndex");
  try {
    const load = async (headers = {}) => {
      // 同一模拟客户端覆盖整组边界，独立于其他图搜用例的限流窗口。
      const response = await GET(new Request("https://site.invalid/api/kits/similar?id=" + id, {
        headers: { "X-Forwarded-For": "192.0.2.17", ...headers },
      }));
      expect(response.status).toBe(200);
      return (await response.json()).items;
    };
    for (const distance of [0, 10, 36, 37, 80]) {
      grid.mockResolvedValue(new Map([[id, Buffer.alloc(192)], [rows[1].id, Buffer.alloc(192, distance)]]));
      const open = await load();
      expect(open.map((hit: {id:string}) => hit.id)).toEqual(distance <= 36 ? [rows[1].id] : []);
      expect(await load(authorized)).toEqual(open);
    }
    grid.mockResolvedValue(new Map([
      [id, Buffer.alloc(192)], [rows[1].id, Buffer.alloc(192, 28)], [rows[2].id, Buffer.alloc(192, 6)],
    ]));
    const ordered = await load();
    expect(ordered.map((hit: {id:string}) => hit.id)).toEqual([rows[2].id, rows[1].id]);
    expect(await load(authorized)).toEqual(ordered);
    grid.mockRejectedValue(Error("无图库"));
    expect(await load()).toEqual([]);
    expect(await load(authorized)).toEqual([]);
    expect(api).toHaveBeenCalledTimes(7);
  } finally {
    grid.mockRestore();
  }
});

it("图库色块更新同时使公开型号库和推荐记忆失效", async () => {
  const root = await mkdtemp(join(tmpdir(), "lemo-grid-"));
  vi.stubEnv("LEMO_SYNC_DIR", root);
  try {
    const read = async () => {
      const result = await GET(new Request("https://fixture.invalid/api/kits/similar?id=" + id));
      const list = await search(new Request("https://fixture.invalid/api/search/kits", {
        method:"POST", body:JSON.stringify({page:1, view:"library", keyword:"", brand:"", grade:"", scale:""}),
      }));
      expect(result.status).toBe(200);
      expect(list.status).toBe(200);
      const {bank} = await result.json();
      expect(bank).toMatch(/^[a-f0-9]{16}$/);
      expect((await list.json()).bank).toBe(bank);
      return bank;
    };
    const before = await read();
    await mkdir(join(root, "public-covers"));
    await writeFile(join(root, "public-covers", "visual-grid-v1.json"),
      JSON.stringify({ sample: Buffer.alloc(192).toString("base64") }));
    expect(await read()).not.toBe(before);
  } finally {
    await rm(root, { recursive:true, force:true });
  }
});

it("成对向量优先于色块，单边缺向量才回退，两种目录给出相同结果", async () => {
  const looks = new Map(rows.map(({ id, brand }) => [id, {
    id, key:id, name:text, kind:"机娘", brand, files:[id], tags:resolveTags(id, "a", []),
  }]));
  const vector = (value: number) => decodeVector(Buffer.alloc(512, value).toString("base64"))!;
  const grids = new Map(rows.map(({id}) => [id, Buffer.alloc(192)]));
  const bank = new Map([[id, vector(1)], [rows[1].id, vector(255)]]);
  const open = await recommendations(id, looks, bank, grids);
  expect(open.map(hit => hit.id)).toEqual([rows[2].id]);
  expect(similarCatalog(id, {index:{entries:[], looks}, bank, grids, partial:undefined})).toEqual(open);
});
