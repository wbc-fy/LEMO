/**
 * M1-d 加工成本实测（决定 worker 的 mem_limit 与 v1 参数集，不拍脑袋）
 *   用法：node bench.mjs <glb 路径> [--simplify 0.5] [--draco]
 * 输出：逐阶段 字节/耗时/Δ + 峰值 RSS + 顶点与网格数
 */
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, dedup, prune, resample, simplify, draco, meshopt } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";

const file = process.argv[2];
if (!file) {
  console.error("用法: node bench.mjs <glb 路径> [--simplify <ratio>] [--draco]");
  process.exit(2);
}
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const SIMP = arg("--simplify", null) === null ? null : Number(arg("--simplify", "1"));
const DRACO_ON = process.argv.includes("--draco");

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "draco3d.decoder": await draco3d.createDecoderModule(),
    "draco3d.encoder": await draco3d.createEncoderModule(),
  });

const input = readFileSync(file);
let peakRss = process.memoryUsage().rss;
const sample = () => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
};
const MB = (n) => (n / 1024 / 1024).toFixed(2) + " MB";
const countPrims = (doc) => {
  let tris = 0;
  let verts = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices();
      const pos = p.getAttribute("POSITION");
      tris += (idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3;
      verts += pos ? pos.getCount() : 0;
    }
  }
  return { tris: Math.round(tris), verts };
};

console.log(`输入 ${file} = ${MB(input.length)}`);
const t0 = Date.now();
const doc = await io.readBinary(new Uint8Array(input));
const c0 = countPrims(doc);
console.log(`read      ${String(input.length).padStart(10)} B  ${String(Date.now() - t0).padStart(6)} ms   网格=${doc.getRoot().listMeshes().length} 节点=${doc.getRoot().listNodes().length} 三角≈${c0.tris} 顶点≈${c0.verts}`);
sample();

let prev = input.length;
const run = async (label, fn) => {
  const t = Date.now();
  try {
    await doc.transform(fn());
  } catch (e) {
    console.log(`${label.padEnd(10)}  ✗ 抛错: ${String(e.message).slice(0, 120)}`);
    return;
  }
  const bytes = (await io.writeBinary(doc)).length;
  const c = countPrims(doc);
  console.log(`${label.padEnd(10)}  ${String(bytes).padStart(10)} B  ${String(Date.now() - t).padStart(6)} ms  Δ=${((bytes - prev) / 1024 / 1024).toFixed(2).padStart(8)} MB  三角≈${c.tris} 顶点≈${c.verts}`);
  prev = bytes;
  sample();
};

await run("weld", () => weld());
await run("dedup", () => dedup());
await run("prune", () => prune());
await run("resample", () => resample());
if (SIMP !== null && SIMP < 1) await run(`simplify(${SIMP})`, () => simplify({ ratio: SIMP, error: 0.001 }));
if (DRACO_ON) await run("draco", () => draco({ method: "edgebreaker" }));
if (process.argv.includes("--meshopt")) await run("meshopt", () => meshopt());

console.log(`\n最终 ${MB(prev)}（相对输入 ${(100 * prev / input.length).toFixed(1)}%）`);
console.log(`峰值 RSS ${(peakRss / 1024 / 1024).toFixed(0)} MB   总耗时 ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(`heapUsed ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(0)} MB`);
