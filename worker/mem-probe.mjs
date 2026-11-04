/** 固定开销 vs 边际：同一文件跑 N 遍（每遍释放），看 RSS 台阶怎么长 */
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, dedup, prune, resample, draco } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "draco3d.decoder": await draco3d.createDecoderModule(),
    "draco3d.encoder": await draco3d.createEncoderModule(),
  });

const MB = (n) => (n / 1024 / 1024).toFixed(0);
const file = "E:/LEMO/public/models/lm01/parts.glb";
const bytes = readFileSync(file);
console.log(`启动 RSS=${MB(process.memoryUsage().rss)}  heapUsed=${MB(process.memoryUsage().heapUsed)}   输入=${MB(bytes.length)} MB`);

for (const k of [1, 2, 4, 8]) {
  let peak = process.memoryUsage().rss;
  const t = Date.now();
  for (let i = 0; i < k; i++) {
    const doc = await io.readBinary(bytes);
    await doc.transform(weld());
    await doc.transform(dedup(), prune(), resample());
    await doc.transform(draco({ method: "edgebreaker" }));
    const out = await io.writeBinary(doc);
    if (out.length < 1) throw new Error("impossible");
    global.gc?.();
  }
  peak = Math.max(peak, process.memoryUsage().rss);
  console.log(`${k} 遍(每遍 ${MB(bytes.length)} MB)  峰值 RSS=${MB(peak)} MB  用时 ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
console.log("说明：逐遍峰值几乎不涨 = 单遍处理是常驻开销+一份工作集，不是累加；");
console.log("      要估大文件，用「工作集 ≈ 峰值 RSS − 启动 RSS」这一档乘输入倍数。");
