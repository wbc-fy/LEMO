// 在本机私有目录离线生成独立发布包。输入文件不进入 Git 或构建上下文。
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const [input, batch] = process.argv.slice(2);
if (!input || !/^[a-z0-9-]+$/.test(batch ?? "")) throw Error("用法：node scripts/prepare-kit-oss.mjs 原图目录 批次名");
const dest = path.join(".model-sync", batch);
const out = path.join(dest, "objects");
fs.mkdirSync(".model-sync", { recursive:true });
// 拒绝复用旧批次，含正在挂载的 public-covers，避免覆盖固定清单。
if (batch === "public-covers" || fs.existsSync(dest)) throw Error("请使用新的批次目录");
fs.mkdirSync(dest);
fs.mkdirSync(out);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const catalog = {};
const checks = [];
function pack(id, stem, { format, sha256, list }) {
  if (!["jpeg","png","webp"].includes(format)) throw Error("图片格式无效 " + stem);
  const original = fs.readFileSync(path.join(input, stem + ".original." + format));
  const thumb = fs.readFileSync(path.join(input, stem + ".list.webp"));
  const kind = b => b.subarray(0,3).toString("hex") === "ffd8ff" ? "jpeg" :
    b.subarray(0,8).toString("hex") === "89504e470d0a1a0a" ? "png" :
    b.toString("ascii",0,4) === "RIFF" && b.toString("ascii",8,12) === "WEBP" ? "webp" : "";
  if (hash(original) !== sha256 || kind(original) !== format || kind(thumb) !== "webp" || thumb.length !== list) throw Error("原图或缩略图不匹配 " + id);
  const base = id + "-" + hash(sha256 + hash(thumb)).slice(0,20);
  const file = base + "." + (format === "jpeg" ? "jpg" : format);
  for (const [key, bytes] of [[file,original],[base + "-thumb.webp",thumb]]) {
    fs.writeFileSync(path.join(out,key),bytes,{ flag:"wx" });
    checks.push(hash(bytes) + "  " + key);
  }
  return file;
}

for (const row of JSON.parse(fs.readFileSync(path.join(input,"index.json"), "utf8"))) {
  const { id, name, brand, productNo, site, page, gallery = [], info } = row;
  if (!/^[a-z0-9]{15}$/.test(id) || catalog[id] || !Array.isArray(gallery) || gallery.length > 8 ||
    !site?.trim() || new URL(page).protocol !== "https:" || /hpoi/i.test(page)) throw Error("型号或出处无效");
  const file = pack(id, id, row);
  const extra = gallery.map((pic, index) => pack(id, id + "." + (index + 1), pic));
  catalog[id] = { name, brand, productNo, site, page, file, ...(extra.length ? {gallery:extra} : {}), info };
}
const raw = JSON.stringify(catalog);
for (const name of ["catalog-gallery.json", "catalog-" + hash(raw) + ".json"]) {
  fs.writeFileSync(path.join(dest,name),raw,{ flag:"wx" });
}
fs.writeFileSync(path.join(dest,"checks.txt"),checks.join("\n")+"\n");
console.log("型号",Object.keys(catalog).length,"文件",checks.length,"清单 SHA256",hash(raw));
