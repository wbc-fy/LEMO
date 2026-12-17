// 人工选择图片顺序，首张作封面。发布清单不带抓取地址或内部审核信息。
import {readFile,writeFile,mkdir,copyFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {catalogSource,manufacturer,sources} from "../src/lib/catalogRegistry.mjs";
import {catalogBrands,modelBrands,reviewedEdition,supplementSource} from "../src/lib/modelSync.ts";
import {validPhoto} from "./lib/catalog-index.mjs";
import {makers,imageAllowed} from "./lib/makers.mjs";
import {product,duplicate} from "./lib/model-sources.mjs";

const root=resolve(process.env.LEMO_SYNC_DIR||".model-sync","makers");
const read=async name=>JSON.parse(await readFile(resolve(root,name),"utf8"));
const sha=buf=>createHash("sha256").update(buf).digest("hex");
const approved=await read("approved.json");
const rows={}, known=[], checks=[];
for(const [key,m] of Object.entries({...makers,catalog:null})){
  const state=await read(key+".json").catch(e=>{if(e.code!=="ENOENT") throw e;return {products:[]}});
  for(const item of state.products){
    const id=item.kit.id;
    if(!Object.hasOwn(approved,id)) continue;
    const {id:ignored,...data}=item.kit;
    const selected=approved[id];
    if(selected.name) data.name=selected.name;
    if(selected.aliases) data.aliases=selected.aliases;
    const {kit}=product(data);
    const source=catalogSource(kit.sourceUrl);
    const site=m?.site??sources[source]?.[2];
    if(!m&&(!source||!(catalogBrands.includes(kit.brand)||reviewedEdition(kit)||supplementSource(kit.brand,kit.sourceUrl)))) throw Error("目录厂商或来源无效 "+id);
    if(kit.id!==id||kit.brand!==(m?.brand??manufacturer(item.vendor,kit.sourceUrl))||item.site!==site||duplicate(kit,known)) throw Error("厂商或版本冲突 "+id);
    known.push(kit);
    const order=selected.order;
    if(!Array.isArray(order)||order.length<2||order.length>9||new Set(order).size!==order.length) throw Error("选图数量错误 "+id);
    const files=[];
    for(const index of order){
      const p=item.photos[index-1];
      if(!Number.isInteger(index)||!p||!(m?imageAllowed(key,p.url):validPhoto(source,p.url))||Math.max(p.width,p.height)<900) throw Error("选图无效 "+id);
      const stem=id+"-"+sha(p.sha+p.thumb).slice(0,20);
      if(!p.file.startsWith(stem+".")||!/^[a-z0-9-]+\.(jpg|png|webp)$/.test(p.file)) throw Error("文件名不符 "+id);
      for(const [name,digest] of [[p.file,p.sha],[stem+"-thumb.webp",p.thumb]]){
        const path=resolve(root,"objects",name);
        if(sha(await readFile(path))!==digest) throw Error("文件摘要不符 "+name);
        checks.push([name,digest]);
      }
      files.push(p.file);
    }
    const {name,brand,sourceUrl:page,productNo="",aliases,scale}=kit;
    rows[id]={name,brand,page,productNo,aliases,scale,site,productType:kit.productType,...(kit.grade!=="other"?{grade:kit.grade}:{}),info:{...item.info,...selected.info},file:files[0],gallery:files.slice(1)};
  }
}
if(!known.length||known.length!==Object.keys(approved).length) throw Error("审核清单存在未知编号或为空");
const absent=[...new Set(known.map(k=>k.brand).filter(b=>!modelBrands.includes(b)))];
if(absent.length) throw Error("请先登记前台筛选品牌 "+absent.join("、"));
const raw=JSON.stringify(rows), digest=sha(raw);
const dest=resolve(root,digest);
const base=resolve(dest,"upload/mod-parts/kit-covers");
await mkdir(resolve(base,"manifests"),{recursive:true});
for(const [name] of checks) await copyFile(resolve(root,"objects",name),resolve(base,name));
await writeFile(resolve(base,"manifests/makers-"+digest+".json"),raw);
await writeFile(resolve(dest,"checks.txt"),checks.map(([name,h])=>h+"  "+name+"\n").join(""));
console.log("核验型号",known.length,"图片文件",checks.length,"版本",digest);
