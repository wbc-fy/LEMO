import { liveGallery } from "./lib/live-gallery.mjs";
import { readFile, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { makerDigest } from "../src/lib/makerRelease.ts";
import { hash, inspectFile, palette } from "./lib/kit-palette.mjs";
import { visualSignature } from "../src/lib/visualSignature.mjs";
const root = resolve(
  process.env.LEMO_SYNC_DIR || ".model-sync",
  "public-covers",
);
const dirs = process.argv.slice(2);
if (!dirs.length) throw Error("缺少本机图库路径");
const file = resolve(root, "palette-v1.json");
const visualFile = resolve(root, "visual-grid-v1.json");
async function load(name, digest) {
  const raw = await readFile(resolve(root, name));
  if (!digest || hash(raw) !== digest) throw Error("发布清单未通过摘要核对");
  return JSON.parse(raw.toString());
}
const base = (
  await readFile(
    new URL("../src/lib/publicKitCovers.ts", import.meta.url),
    "utf8",
  )
).match(/coverDigest = "([a-f0-9]{64})"/)?.[1];
const live = liveGallery(root);
const all = {
  ...live,
  ...(await load("makers-" + makerDigest + ".json", makerDigest)),
  ...(await load("catalog-gallery.json", base)),
};
const old = await readFile(file, "utf8").then(JSON.parse, (e) => {
  if (e.code === "ENOENT") return {};
  throw e;
});
const previous = await readFile(visualFile, "utf8").then(JSON.parse, e => {
  if (e.code === "ENOENT") return {};
  throw e;
});
const grids = {};
const rows = {},
  jobs = [];
for (const [id, r] of Object.entries(all)) {
  for (const f of [r.file, ...(r.gallery || [])]) {
    if (
      !/^[a-z0-9]{15}-[a-f0-9]{20}\.(jpg|png|webp)$/.test(f) ||
      !f.startsWith(id + "-")
    )
      throw Error("非法图片标识");
    if (Array.isArray(old[f])) rows[f] = old[f];
    if (typeof previous[f] === "string" && previous[f].length === 256) grids[f] = previous[f];
    if (!rows[f] || !grids[f]) jobs.push(f);
  }
}
const plan = await readFile(
  resolve(root, "..", "knowledge-plan.json"),
  "utf8",
).then(JSON.parse, (e) => {
  if (e.code === "ENOENT") return {};
  throw e;
});
const priorities = new Map((plan.rows || []).map((r) => [r.id, r.priority]));
jobs.sort(
  (a, b) =>
    (priorities.get(a.slice(0, 15)) ?? 1) -
    (priorities.get(b.slice(0, 15)) ?? 1),
);
let failed = 0;
console.log(
  "档案",
  Object.keys(all).length,
  "复用",
  Object.keys(rows).length,
  "待处理图片",
  jobs.length,
);
for (let i = 0; i < jobs.length; i += 4) {
  await Promise.all(
    jobs.slice(i, i + 4).map(async (f) => {
      const result = await inspectFile(f, dirs, async thumb => ({
        colors: rows[f] ?? await palette(thumb),
        grid: grids[f] ?? await visualSignature(thumb),
      }));
      if (result) {
        rows[f] = result.colors;
        grids[f] = result.grid;
      }
      else failed++;
    }),
  );
  if ((i + 4) % 1000 === 0) console.log("已检查", i + 4);
}
if (failed || JSON.stringify(liveGallery(root)) !== JSON.stringify(live))
  throw Error("图片缺失或图库已切换，保留原配色索引并等待重试");
const tmp = file + "." + process.pid + ".tmp";
await writeFile(tmp, JSON.stringify(rows), { mode: 0o600 });
await rename(tmp, file);
const gridTmp = visualFile + "." + process.pid + ".tmp";
await writeFile(gridTmp, JSON.stringify(grids), { mode: 0o600 });
await rename(gridTmp, visualFile);
console.log("覆盖图片", Object.keys(rows).length, "不可用", failed);
