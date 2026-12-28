// 本地私有工作目录。默认只准备复核记录，显式批准后才从厂商读图，不写网站或云端。
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { officialPair, reviewed } from "../src/lib/kitOfficials.mjs";

const [mode, input, batch] = process.argv.slice(2);
if (!["review","stage"].includes(mode) || !input || !/^[a-z0-9-]+$/.test(batch || ""))
  throw Error("用法：node scripts/kit-official.mjs review|stage 私有文件 批次名");
const dir = resolve(".model-sync", "official-" + batch);
const raw = await readFile(input, "utf8");
const write = (file, bytes) => writeFile(join(dir, file), bytes, {flag:"wx", mode:0o600});
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
async function original(url) {
  const res = await fetch(url, {redirect:"error", signal:AbortSignal.timeout(20000)});
  const limit = 16 * 1024 * 1024;
  if (!res.ok || !res.body || !/^image\/(jpeg|png|webp)\b/i.test(res.headers.get("content-type") || "") ||
    Number(res.headers.get("content-length")) > limit) throw Error("图源不可用，停止本批次");
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw Error("单图超过 16 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
if (mode === "review") {
  // 只解析离线核对文件的 JSON，不执行网页中的任何代码。
  const records = JSON.parse(raw.match(/<script type="application\/json" id="data">([^<]+)<\/script>/)?.[1] ?? raw);
  const rows = records.filter(r => r.status === "官网候选" && r.imgs.length &&
    r.imgs.every(url => officialPair(r.brand,r.url,url))).map(r => ({
      id:r.id, brand:r.brand, name:r.name, productNo:r.sku || "", version:r.version || "", page:r.url,
      images:r.imgs, credit:"", proof:"", checked:false, display:false, mark:false,
    }));
  await mkdir(dir, {recursive:true});
  await write("review.json", JSON.stringify(rows,null,2));
  console.log("待核实",rows.length,"款，未请求图片");
} else {
  const rows = JSON.parse(raw);
  reviewed(rows); // 先整批核对，再发首个请求
  await mkdir(dir,{recursive:true});
  const catalog = {};
  for (const {id,brand,name,productNo,version,page,credit,images} of rows) {
    const files = [];
    for (const url of images) {
      const data = await original(url);
      const image = sharp(data,{limitInputPixels:60000000});
      const {format} = await image.metadata();
      if (!["jpeg","png","webp"].includes(format)) throw Error("文件格式错误");
      const thumb = await image.rotate().resize({width:480,height:480,fit:"inside",withoutEnlargement:true}).webp().toBuffer();
      const key = id + "-" + sha(sha(data) + sha(thumb)).slice(0,20);
      const file = key + "." + (format === "jpeg" ? "jpg" : format);
      await write(file, data);
      await write(key + "-thumb.webp", thumb);
      files.push(file);
      await new Promise(done => setTimeout(done, 1200));
    }
    catalog[id] = {brand,name,productNo,version,site:credit,page,file:files[0],gallery:files.slice(1)};
  }
  const json = JSON.stringify(catalog);
  await write("official.json",json);
  console.log("仅本机暂存，未发布。清单 SHA256",sha(json));
}
