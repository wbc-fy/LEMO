import {createHash} from "node:crypto";
import {sources,catalogSource} from "../../src/lib/catalogRegistry.mjs";
import {productRedirect} from "./catalog-download.mjs";
import {modelFocus} from "./model-focus.mjs";
import {validPhoto} from "./catalog-index.mjs";

export const sha=data=>createHash("sha256").update(data).digest("hex");
export const rowId=r=>"auto"+sha(r.brand+":"+r.page).slice(0,11);
export function shortlist(rows,exclude){
  const brands=new Map();
  for(const row of rows){
    if(row.issue||exclude.has(row.brand)||!catalogSource(row.page)||row.photos.length<2) continue;
    // 仅移除已登记的厂商前缀，保留商品标题本身的排除规则。
    const title=row.brand==="冰感工作室"?row.name.replace(/^Sexy\s*Ice(?:\s*2019)?\b/i,""):row.name;
    if(/blind box|surprise|random|trading|plush|bag|case of|display|bonus only|parts|clothes|head only|body only|kit only|swimsuit|maid|bunny|bikini|lingerie|bath|sexy|ビキニ|水着|バニー|下着|裸|素体|R18|nsfw|pistol|rifle|gun set|weapon|armor set|upgrade|special order|face maker|effect set|accessor/i.test(title))continue;
    if(/美少女/.test(row.name)&&modelFocus(row)?.category!=="机娘")continue;
    const score=Number(!!row.info.size)*6+Number(!!row.info.scale)*4+Number(!!row.info.material)*3+
      Number(row.k==="good")*6+Number(row.photos.length>=4)*2+Number(row.name.length<=60)*4+Number(/^[\x20-\x7e]+$/.test(row.name))*2;
    if(!brands.has(row.brand))brands.set(row.brand,[]);
    brands.get(row.brand).push({row,score});
  }
  return [...brands.values()].map(arr=>arr.sort((a,b)=>b.score-a.score).map(r=>r.row));
}
// 地区版必须同时满足实际跳转和规范链接两项证据，不从正文猜测地址。
export function canonicalMatches(page,finalUrl,canonical){
  const clean=url=>url.split("?")[0].replace(/\/$/,"");
  if(!canonical)return false;
  if(clean(canonical)===page)return true;
  return !!finalUrl&&productRedirect(page,page,finalUrl)===finalUrl&&clean(canonical)===clean(finalUrl);
}
export async function prepare(row,fetchBytes,save,verifyPage=true){
  const id=rowId(row), k=catalogSource(row.page);
  if(k!==row.k||!k||row.issue) throw Error("无效来源");
  let html;
  if(verifyPage){
    const trace={};
    html=(await fetchBytes(row.page,false,trace)).toString("utf8");
    const canonical=html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i)?.[1];
    if(!canonicalMatches(row.page,trace.finalUrl,canonical)) throw Error("单品页不匹配");
  }
  const urls=row.photos.slice(0,6).filter(([url])=>validPhoto(k,url)&&(!html||html.includes(url.split("?")[0].split("/").pop())));
  const photos=await buildGallery(id,urls,fetchBytes,save);
  const {brand,name,page,productType,info}=row;
  const kit={id,name,brand,sourceUrl:page,productType,grade:"other",...(info.scale?.startsWith("1/")?{scale:info.scale}:{})};
  return {kit,vendor:row.vendor,info,evidence:html?"page":"catalog",site:sources[k][2],photos,checkedAt:new Date().toISOString()};
}

export async function buildGallery(id,urls,fetchBytes,save,official=false,reviewedPoster=false){
  const photos=[];
  const sharp=(await import("sharp")).default;
  for(const [url,expectedW,expectedH] of urls.slice(0,6)){
    if(photos.length>=3) break;
    globalThis.gc?.();
    const buf=await fetchBytes(url,true),im=sharp(buf,{limitInputPixels:40000000}), meta=await im.metadata();
    const {width,height}=meta;
    if((!official&&(width!==expectedW||height!==expectedH))||(official&&Math.max(width,height)/Math.min(width,height)>(reviewedPoster?10:3.2))||Math.max(width,height)<900||Math.min(width,height)<400||!["jpeg","png","webp"].includes(meta.format))continue;
    const hash=sha(buf);
    if(photos.some(p=>p.sha===hash)) continue;
    const thumb=await im.rotate().resize(reviewedPoster&&height>width*3.2?{width:400,height:540,position:"north"}:{width:400,withoutEnlargement:true}).webp({quality:78}).toBuffer();
    const stem=id+"-"+sha(hash+sha(thumb)).slice(0,20),file=stem+"."+(meta.format==="jpeg"?"jpg":meta.format);
    await save(file,buf);
    await save(stem+"-thumb.webp",thumb);
    photos.push({file,width,height,sha:hash,thumb:sha(thumb),url});
  }
  if(photos.length<2) throw Error("高清图不足或无法对应详情页");
  return photos;
}
