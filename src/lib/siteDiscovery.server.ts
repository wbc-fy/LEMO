import "server-only";
import { readSitePages } from "@lemo/model-library/kitCatalog";
import { configuredRoutes } from "./api/core/site-routing";
import { hash, publicBase } from "./kitData/master.server";
import { kitSchema } from "./schemas";
import { kitSearchText } from "./kitMatching";
import { resolveTags, usable, type Decision } from "./kitTags/model";
import { accessory, category } from "./knowledge/appearanceKind";
import { indexKit } from "./kitData/search.server";
import { kitIndex } from "./kitIndex.server";
import { gridIndex } from "./searchDiscovery.server";
import { clipPort, pictureBank, imageVector, similarity, type Vector } from "./knowledge/clip";
import { visualSignature } from "./visualSignature.mjs";
import { compareGrid, photoIdentity, splitConflictingScales } from "./photoRank.server";
import { describeLook } from "./kitLooks.server";
import { rankLooks, type Appearance } from "./kitLookRanking";
import type { Candidate } from "./kitDiscovery";

type Row = { id:string; title:string; photo?:string[]; review?:Omit<Decision,"kit"> };
type Picture = {grid:Buffer; vector?:Vector};
type SearchIndex = {
  entries:Candidate[]; looks:Map<string,Appearance>; grids:Map<string,Buffer>;
  bank:Map<string,Vector>; partial:boolean;
};

// 仅在完整站进程短存特征，不保存图片、凭证、描述或用户查询。每次读取前重新验票、核对在架集合及版权状态。
const pictures = new Map<string, {value:Picture; expires:number}>();
// 仅记录失败文件的摘要及尝试顺序。未尝试的图先走，失败的轮流重试，避免坏图占满每轮预算。
const failed = new Map<string,number>();
let sequence = 0;
async function fingerprint(url:string, init:RequestInit, signal:AbortSignal):Promise<Picture> {
  const res = await fetch(url, {...init, signal});
  const limit = 3 * 1024 * 1024;
  if (!res.ok || !/^image\/(png|webp|jpeg|avif|gif)\b/i.test(res.headers.get("content-type") || "") ||
    Number(res.headers.get("content-length")) > limit || !res.body) throw Error("图像不可用");
  const reader = res.body.getReader();
  const chunks:Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    if ((length += value.length) > limit) { await reader.cancel(); throw Error("图片过大"); }
    chunks.push(value);
  }
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(Buffer.concat(chunks), {limitInputPixels:4000000, failOn:"warning"})
    .rotate().flatten({background:"white"}).resize(512,512,{fit:"inside",withoutEnlargement:true}).jpeg().toBuffer();
  const grid = Buffer.from(await visualSignature(jpeg), "base64");
  const encoded = await imageVector(jpeg,signal);
  return {grid,vector:encoded?.vector};
}

export async function discoveryCatalog(request:Request, mode:"images" | "semantic" | "text" | "keywords", source?:string):Promise<SearchIndex | undefined> {
  const images = mode === "images" || mode === "semantic";
  const routes = configuredRoutes();
  const authorization = request.headers.get("authorization") || "";
  if (!routes || !authorization) return;
  if (!/^Bearer lweb_[\w.-]{1,2043}$/.test(authorization)) throw Error("本站登录已失效");
  const base = publicBase("site");
  // 禁止调用方选择回源，也不允许将本站凭据发送至工具站。
  if ([routes.pb.tools,routes.web.tools].includes(new URL(base).origin)) throw Error("本站地址配置错误");
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
  const init:RequestInit = {headers:{Authorization:authorization},redirect:"error",cache:"no-store",signal};
  const endpoint = base+"/api/lemo/site-kits?catalog=1&tags=1"+(images?"&covers=1&views=1":"");
  const {items,revision} = await readSitePages<Row>(async page => {
    const response = await fetch(endpoint+"&page="+page,init);
    if (!response.ok) throw Error("本站目录暂不可用");
    return response.json();
  });
  const result:SearchIndex = {entries:[],looks:new Map(),grids:new Map(),bank:new Map(),partial:false};
  const queue:{key:string;url:string;id:string;view:number}[] = [];
  for (const row of items) {
    if (!/^[a-z0-9]{15}$/.test(row.id) || !row.title?.trim() || !row.review) throw Error("本站型号无效");
    const id = "kit:"+row.id;
    const kit = kitSchema.parse({...row,id,name:row.title});
    const tags = resolveTags(id,row.review.edition,[],{kit:id,...row.review});
    const labels = tags.tags.filter(usable).flatMap(tag=>[tag.label,...tag.aliases]);
    result.entries.push({kit,text:kitSearchText(kit,labels)});
    if (mode === "keywords") continue;
    if (accessory.test(kit.name) || (kit.productType && !["拼装","成品"].includes(kit.productType))) continue;
    const record = indexKit({id,name:kit.name,brand:kit.brand || "未知厂商",grade:kit.grade || "",updated:revision ?? ""});
    const type = category(record,labels.join(" "));
    const files:string[] = [];
    if (images) for (const [view,photo] of (row.photo ?? []).slice(0,9).entries()) {
      if (!/^[\w-][\w.-]{0,254}$/.test(photo)) continue;
      const key = "site:"+hash(JSON.stringify([base,id,photo,row.review.edition,clipPort()]));
      files.push(key);
      queue.push({id,key,view,url:base+"/api/files/kits/"+row.id+"/"+photo+"?siteCatalog=1&thumb=640x0"});
    }
    result.looks.set(id,{id,name:kit.name,brand:kit.brand || "",kind:type==="其他"?"":type,files,
      identity:files.length ? photoIdentity(kit) : undefined,tags,key:tags.revision});
  }
  if (mode === "keywords") return result;
  splitConflictingScales(result.looks);
  if (source?.startsWith("kit:") && !result.looks.has(source)) return result;
  // 冷启动先取各款首图，一轮最多 18 张缩略图、三个并发。重试时继续未完成的视角。
  queue.sort((a,b)=>(failed.get(a.key) ?? 0)-(failed.get(b.key) ?? 0) || a.view-b.view || Number(b.id===source)-Number(a.id===source));
  const budget = AbortSignal.any([signal,AbortSignal.timeout(6500)]);
  let next = 0, cold = 0;
  async function worker() {
    while (next < queue.length) {
      const {key,url} = queue[next++];
      const known = pictures.get(key);
      let item = known && known.expires > Date.now() ? known.value : undefined;
      if (!item && !budget.aborted && cold < 18) {
        cold++;
        try {
          item = await fingerprint(url,init,budget);
          failed.delete(key);
          if (pictures.size >= 4096) pictures.delete(pictures.keys().next().value!);
          // 编码服务短暂异常时保留网格，稍后允许重新编码。
          const ttl = clipPort() && !item.vector ? 30000 : 300000;
          pictures.set(key,{value:item,expires:Date.now()+ttl});
        } catch {
          if (!signal.aborted) {
            failed.delete(key);
            if (failed.size >= 4096) failed.delete(failed.keys().next().value!);
            failed.set(key,++sequence);
          }
        }
      }
      if (!item) { result.partial = true; continue; }
      result.grids.set(key,item.grid);
      if (item.vector) result.bank.set(key,item.vector);
      else if (mode === "semantic") result.partial=true;
    }
  }
  await Promise.all(Array.from({length:Math.min(3,queue.length)},worker));
  signal.throwIfAborted();
  if (cold && revision) {
    // 冷图读取可能跨越下架、版权暂停或切号。等待期间版本有变时整批丢弃。
    const check = await fetch(endpoint+"&page=1&revision="+encodeURIComponent(revision),init);
    if (!check.ok || (await check.json()).revision !== revision) throw Error("授权目录已变化");
  }
  return result;
}

// 公开档案仍由原索引匿名加载。本站索引只在本次请求内合入，绝不修改公共索引及向量库。
export async function discoveryIndex(request:Request, image:boolean, encode:boolean, source?:string) {
  let partial = false;
  const unavailable = () => { partial=true; return undefined; };
  const [original,site,bank,grids] = await Promise.all([
    Promise.resolve(kitIndex()).catch(unavailable),
    discoveryCatalog(request,image ? "images" : encode && clipPort() ? "semantic" : "text",source).catch(unavailable),
    encode ? pictureBank().catch(()=>undefined) : undefined,
    image ? gridIndex().catch(()=>undefined) : undefined,
  ]);
  if (!original && !site) throw Error("目录无法读取");
  const index = site ? {
    entries:[...(original?.entries ?? []),...site.entries],
    looks:new Map([...(original?.looks ?? []),...site.looks]),
  } : original!;
  return {
    index,
    bank:site?.bank.size ? new Map([...(bank ?? []),...site.bank]) : bank,
    grids:site?.grids.size ? new Map([...(grids ?? []),...site.grids]) : grids,
    partial:partial || site?.partial || undefined,
  };
}

export function similarCatalog(id:string, catalog:Awaited<ReturnType<typeof discoveryIndex>>) {
  const features = [...catalog.index.looks.values()].map(entry=>{
    const grids = entry.files.flatMap(file => catalog.grids?.get(file) ?? []);
    const look = describeLook(entry,catalog.bank);
    const vector = look.vector;
    return {...look,vector:grids.length || vector ? {grids,vector} : undefined};
  });
  const current = features.find(feature=>feature.entry.id===id);
  if (!current) return [];
  return rankLooks(current,features,(a,b)=>{
    if (a.vector && b.vector) return similarity(a.vector,b.vector);
    if (!a.grids.length || !b.grids.length) return;
    // 使用原以图识模的 36 点色差阈值，转换至跨品牌相似度区间。
    const distance = Math.min(...a.grids.flatMap(left=>b.grids.map(right=>compareGrid(left,right).distance)));
    return 1 - distance * (1 - 0.78) / 36;
  }).slice(0,4);
}
