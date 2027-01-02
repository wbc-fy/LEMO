import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { checkPair } from "@lemo/auth/site-session";

const source = readFileSync("mobile/android/app/src/debug/assets/legacy-cabinet.js", "utf8");
const site = "sitefixture0001", tools = "toolfixture0001";
const identity = (id: string) => ({ record:{id}, sid:"a".repeat(64), subject:"b".repeat(32),
  expires:Date.now()+60000, token:"private-test" });

async function inspect(options: {switchAccount?:boolean; owner?:string; missing?:boolean; count?:number; expired?:boolean} = {}) {
  const pair = {site:identity(site), tools:identity(tools)};
  checkPair(pair);
  if (options.expired) pair.site.expires = 0;
  const count = options.count ?? 9;
  const files = Array.from({length:count}, () => new Blob(["fixture"]));
  const edit = "lemo.cabinet.addItemDraft:edit:" + site + ":item";
  const values = new Map<string,unknown>([
    ["edit:pocketbase:"+edit, {values:{note:"private-test"}, changed:["note"],
      album:{keep:[], original:[], files, coverIndex:7}}],
    ["edit:pocketbase:"+edit.replace(site,tools), {values:{}, changed:[]}],
    ["queue:user:"+site+":new", {item:{id:"new", ownerId:site}, files, coverIndex:7}],
    ["snapshot:user:"+site, {models:[{ownerId:site,id:"saved"}]}],
  ]);
  const result = (value:unknown) => {
    const req = {result:value, onsuccess:()=>{}};
    queueMicrotask(() => req.onsuccess());
    return req;
  };
  const db = {
    version:1, close(){},
    transaction(name:string, mode:string) {
      if(name!=="records" || mode!=="readonly") throw Error();
      return { objectStore:() => ({
        get:(key:string) => result(values.get(key)),
        getAllKeys:([start,end]:string[]) => result([...values.keys()].filter(k=>k>=start && k<=end)),
      }) };
    },
  };
  let reads = 0;
  const window = {origin:"https://lemo67.net", expectedToolOwner:options.owner ?? tools,
    transfer:null as null | {error?:boolean;data?:string;end?:boolean}, advance:async()=>{} };
  class Reader {
    result = "";
    onload = ()=>{};
    async readAsDataURL(blob:Blob) {
      this.result = "data:," + Buffer.from(await blob.arrayBuffer()).toString("base64");
      this.onload();
    }
  }
  runInNewContext(source, {window, Blob, FileReader:Reader,
    localStorage:{length:1,key:()=>edit,getItem:()=>null},
    sessionStorage:{getItem:(key:string) => {
      if (key !== "lemo.shared.v1:https://api.lemo67.net:https://api.lemo67.com" || options.missing) return null;
      if (options.switchAccount && ++reads > 1) pair.site.record.id = "otherfixture001";
      return JSON.stringify(pair);
    }},
    IDBKeyRange:{bound:(a:string,b:string)=>[a,b]},
    indexedDB:{databases:async()=>[{name:"lemo.cabinet.offline"}],open:()=>result(db)},
  });
  await new Promise(resolve=>setImmediate(resolve));
  if (!window.transfer?.data) return window.transfer;
  const manifest = JSON.parse(Buffer.from(window.transfer.data,"base64").toString());
  await window.advance();
  expect(window.transfer).toEqual({end:true});
  return manifest;
}

it("只读盘点以站点 ID 查找九图草稿，去重旧键，回传数量且不复制内容", async () => {
  expect(await inspect()).toEqual({previewOnly:true,saved:1,pending:1,photos:9,drafts:1});
});

it("会话失效、归属不明、切号或相册异常时一律拒绝，禁止判为空库", async () => {
  for (const input of [{missing:true},{expired:true},{owner:site},{switchAccount:true},{count:10},{count:2}])
    expect(await inspect(input)).toEqual({error:true});
});
