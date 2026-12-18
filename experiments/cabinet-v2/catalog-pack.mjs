// 离线快照只投影 kits 的商品资料。目录、核验清单、图片和生成文件均由调用方提供，不提交仓库。
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import sharp from "sharp";
const [source, dbFile, dest, baseFile, makerFile, ...dirs] = process.argv.slice(2);
const read = (p) => readFileSync(p, "utf8");
const lib = (f) => read(join(source, "src/lib", f));
const code = stripTypeScriptTypes(lib("kitLines.ts")).replace(
  /import kotobukiya from .*?;/,
  "const kotobukiya=" + lib("kotobukiyaLines.json") + ";",
);
const { kitLines } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
function manifest(file, config) {
  const raw = read(file);
  if (!lib(config).includes(createHash("sha256").update(raw).digest("hex"))) throw Error("清单摘要不匹配");
  return JSON.parse(raw);
}
const covers = { ...manifest(makerFile, "makerRelease.ts"), ...manifest(baseFile, "publicKitCovers.ts") };
// 旧版已核验封面仅在型号、厂商、品番与名称一致时作回退，保留其实际出处。
const legacy = process.env.LEMO_PREVIEW_OLD_COVERS;
let fallback = {};
if (legacy) {
  const raw = read(legacy);
  if (
    createHash("sha256").update(raw).digest("hex") !==
    "5ac9e98abbf710b183487c6c83500ed2bd477c647892009f78ff47030e3aec3d"
  )
    throw Error("历史图库摘要不匹配");
  fallback = JSON.parse(raw);
}
const thumbs = new Map();
for (const dir of new Set(dirs)) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) if (f.endsWith("-thumb.webp")) thumbs.set(f, join(dir, f));
}
const db = new DatabaseSync(dbFile, { readOnly: true });
const rows = db
  .prepare(
    "SELECT id,name,brand,grade,scale,productNo,productType,sourceUrl,releaseDate,jan,aliases,version,englishName,machineCode FROM kits ORDER BY id",
  )
  .all();
db.close();
const imports = join(source, "scripts/ops/kit-import");
for (const file of readdirSync(imports).sort()) {
  if (!file.endsWith(".js")) continue;
  const chunk = read(join(imports, file)).replaceAll("\r\n", "\n").split("const products = ")[1];
  if (!chunk) throw Error("未识别的型号清单 " + file);
  rows.push(...JSON.parse(chunk.split("\n  ];")[0] + "]"));
}
const seen = new Set(),
  items = [],
  missing = [];
const valid = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !/hpoi/i.test(u.hostname) ? url : "";
  } catch {
    return "";
  }
};
for (const r of rows) {
  if (seen.has(r.id)) continue;
  seen.add(r.id);
  const art = [covers[r.id], fallback[r.id]].find(
    (a) =>
      a &&
      a.name === r.name &&
      a.brand === r.brand &&
      a.productNo === (r.productNo || "") &&
      valid(a.page) &&
      a.file.startsWith(r.id + "-") &&
      thumbs.has(a.file.replace(/\.\w+$/, "-thumb.webp")),
  );
  const thumb = art && thumbs.get(art.file.replace(/\.\w+$/, "-thumb.webp"));
  const k = {
    id: r.id,
    brand: r.brand,
    name: r.name,
    grade: r.grade === "other" ? "" : r.grade,
    scale: r.scale || art?.info?.scale || "",
    no: r.productNo || "",
    type: r.productType || "",
    jan: r.jan || "",
    date: r.releaseDate || "",
    alias: [r.aliases, r.englishName, r.machineCode, r.version].filter(Boolean).join(" "),
    source: valid(r.sourceUrl),
    lines: kitLines(r),
  };
  if (thumb) {
    k.site = art.site;
    k.page = art.page;
    k.path = thumb;
  } else missing.push([r.id, r.name, "缺匹配"]);
  items.push(k);
}
console.log(
  "型号",
  items.length,
  "缺图",
  missing.length,
  "厂商",
  new Set(items.map((k) => k.brand)).size,
  "示例",
  missing.slice(0, 3),
);
console.log("高达RG", items.filter((k) => k.grade === "RG" && k.lines.includes("高达")).length);
let offset = 0;
sharp.concurrency(1);
await Promise.all(
  Array.from({ length: 5 }, async () => {
    while (offset < items.length) {
      const k = items[offset++];
      if (!k.path) continue;
      k.image =
        "data:image/webp;base64," +
        (
          await sharp(k.path)
            .resize(168, 168, { fit: "inside", withoutEnlargement: true })
            .webp({ quality: 63 })
            .toBuffer()
        ).toString("base64");
      delete k.path;
    }
  }),
);
writeFileSync(dest, JSON.stringify(items));
