import "../fixtures/emptyKitReviews";
import { afterEach, expect, it, vi } from "vitest";
import { readSitePages } from "@lemo/model-library/kitCatalog";
import { selectSiteKit } from "@lemo/cabinet/links";
import { kitHref } from "@/lib/siteTags";
import { siteKnowledge } from "@/lib/knowledge/site-kits";
import { catalogTools } from "@/lib/knowledge/catalog-tools";
import { historySources } from "@/lib/knowledge/live";
import { toolPanelTarget } from "../../apps/admin/adminHomeModel";
import { normalizeClientCitations } from "@/lib/knowledge/citation-types";
import { linkReviews } from "@/lib/knowledge/web-reviews";
import { feedbackKit } from "@/lib/knowledge/player-terms";
import { watchUpdates } from "@/lib/kitWatch";

vi.mock("@/lib/config", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/config")>(), pairedSite:true,
}));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const id = "sitefixture0001";
const reference = "kit:" + id;
const href = "/tags?type=kit&value=kit%3A" + id;

it("不同来源同号型号不混用链接，换型号只更换关联，不清掉改件", () => {
  expect(kitHref(id)).toBe("/kits/" + id);
  expect(kitHref(reference)).toBe(href);
  expect(selectSiteKit(["part","hidden-kit:old"],reference)).toEqual({kitId:"",modPartIds:["part",reference]});
  expect(selectSiteKit(["part",reference],"").modPartIds).toEqual(["part"]);
  const watch = {wishes:[{id:reference,name:"本站型号",since:"2026-01-01",remind:true}],read:[],brands:[]};
  const updates = watchUpdates(watch,[{id:reference,name:"联验",releaseDate:"2026-01-05"}],"2026-01-02");
  expect(updates.alerts[0].href).toBe(href);
  expect(watchUpdates(watch,[],"2026-01-02").alerts).toEqual([]);
});

it("目录只复用本次验票命中的版本，拒绝跨版本分页和未命中的空回执", async () => {
  const cached = {items:[{id}],revision:"a"};
  const read = vi.fn(async () => ({items:[],more:false,unchanged:true,revision:"a"}));
  expect(await readSitePages(read,cached)).toBe(cached);
  expect(read).toHaveBeenCalledTimes(1);
  await expect(readSitePages(read)).rejects.toThrow("目录已变化");
  await expect(readSitePages(async page => ({items:[{id}],more:page===1,revision:String(page)}))).rejects.toThrow("目录已变化");
});

it("小乐同轮读取两地同号档案，仅本站获得临时凭据，缺来源或下架的条目不恢复引用", async () => {
  vi.stubEnv("LEMO_PB_SERVER_URL","https://site.invalid");
  vi.stubEnv("LEMO_KNOWLEDGE_BACKEND","public");
  const signal = new AbortController().signal;
  const name = "星辰联验机甲";
  const row = { id,brand:"万代",title:name,sourceUrl:"https://example.invalid/kit" };
  const record = {...row,name:"共享版",updated:"v1"};
  let available = true, reviewed = true;
  const api = vi.fn(async (url:string,init?:RequestInit) => {
    if (String(url).startsWith("https://site.invalid/api/lemo/site-kits?")) {
      return Response.json({items:available ? [row,{...row,id:"sitefixture0002",sourceUrl:""}] : [],more:false});
    }
    if (String(url).includes("/comments/")) return Response.json({items:reviewed ? [{
      id:"comment00000001",legacyId:"cmt_1",postId:reference,targetType:"kit",updated:"2",parentId:"",
      text:"我这盒组合度偏紧，需要修桩。",authorId:"alice",
    }] : []});
    if (String(url).includes("/posts/")) return Response.json({items:[]});
    return Response.json({totalItems:1,items:[record]});
  });
  vi.stubGlobal("fetch",api);
  expect(siteKnowledge("tools",signal)).toBeUndefined();
  const read = siteKnowledge("lweb_mock",signal)!;
  expect(await read()).toMatchObject([{id:reference,name,sourceUrl:""}]);
  const session = catalogTools(signal,undefined,read);
  const run = (name:string,args:unknown) => session.tools.find(tool=>tool.name===name)!.run(args);
  expect(await run("search_models",{groups:[{any:[name]},{any:["共享版"]}]})).toMatchObject([{count:1},{count:1}]);
  await run("compare_models",{keys:["K1","K2"],recommend:false,online:false});
  const key = "kits/"+reference;
  expect(session.citations).toContainEqual(expect.objectContaining({sourceId:key,href}));
  const previous = api.mock.calls.length;
  expect((await historySources([key,key],read))(key)).toMatchObject({href,title:name});
  expect(api.mock.calls.slice(previous).map(([url]) => String(url))).toEqual(["https://site.invalid/api/lemo/site-kits?ids="+id]);
  const citation = session.citations.find(c=>c.sourceId===key)!;
  const [linked] = await linkReviews([citation]);
  expect(linked.reviewLinks).toEqual([href+"#comment-cmt_1"]);
  expect(normalizeClientCitations([linked])[0]).toMatchObject({href,reviewLinks:linked.reviewLinks});
  expect(normalizeClientCitations([{...linked,href:href+"x"}])).toEqual([]);
  reviewed = false;
  expect((await linkReviews([citation]))[0].reviewLinks).toEqual([]);
  available = false;
  expect((await historySources([key],read))(key)).toBeFalsy();
  for (const [url,init] of api.mock.calls) {
    const local = String(url).startsWith("https://site.invalid/api/lemo/site-kits?");
    expect(new Headers(init?.headers).get("authorization")).toBe(local ? "Bearer lweb_mock" : null);
    if (local) expect(init).toMatchObject({cache:"no-store",redirect:"error"});
  }
});

it("站内标签按来源绑定评价，歧义、伪造和无关联帖子不记票", () => {
  const tags = ["乐模 型号/" + reference];
  expect(feedbackKit({tags})).toBe(reference);
  expect(feedbackKit({tags,kitId:id})).toBe("");
  expect(feedbackKit({tags:["乐模 型号/kit:bad"]})).toBe("");
  expect(feedbackKit({tags:[]})).toBe("");
});
it("只有工具站后台可接收这两个管理目标，其余片段一律忽略", () => {
  for (const key of ["guardian","automation"]) {
    expect(toolPanelTarget("#"+key,false)).toBe(key);
    expect(toolPanelTarget("#"+key,true)).toBeNull();
  }
  for (const hash of ["","//example.invalid","#users","#guardian?token=1"]) expect(toolPanelTarget(hash,false)).toBeNull();
});
