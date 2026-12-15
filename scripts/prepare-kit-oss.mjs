// 在本机私有目录离线生成独立发布包。输入文件不进入 Git 或构建上下文。
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const [input, batch] = process.argv.slice(2);
if (!input || !/^[a-z0-9-]+$/.test(batch ?? "")) throw Error("用法：node scripts/prepare-kit-oss.mjs 原图目录 批次名");
const dest = path.join(".model-sync", batch);
const out = path.join(dest, "objects");
fs.mkdirSync(out, { recursive:true });
if (fs.readdirSync(out).length) throw Error("请使用新的空批次目录");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const catalog = {};
const checks = [];
for (const { id, name, brand, productNo, site, page, format, sha256, list } of JSON.parse(fs.readFileSync(path.join(input,"index.json"), "utf8"))) {
  if (!/^[a-z0-9]{15}$/.test(id) || catalog[id] || !["jpeg","png","webp"].includes(format) ||
    !site?.trim() || new URL(page).protocol !== "https:" || /hpoi/i.test(page)) throw Error("型号或出处无效");
  const original = fs.readFileSync(path.join(input, id + ".original." + format));
  const thumb = fs.readFileSync(path.join(input, id + ".list.webp"));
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
  catalog[id] = { name, brand, productNo, site, page, file };
}
const raw = JSON.stringify(catalog);
fs.writeFileSync(path.join(dest,"catalog-oss.json"),raw);
fs.writeFileSync(path.join(dest,"checks.txt"),checks.join("\n")+"\n");
console.log("型号",Object.keys(catalog).length,"文件",checks.length,"清单 SHA256",hash(raw));
