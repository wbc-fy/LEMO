/**
 * M1-d 加工管线（worker 的唯一实质工作，独立于 Next 运行时）
 *
 * 为什么单独成进程：CLAUDE 红线与 PLAN §3-2 都写明**不得在 Web 容器内同步跑**——
 * gltf-transform 是 CPU+内存密集，2C2G 上和 Next/PocketBase 抢核会连带整站变慢，
 * 而且一次 100MB 文件的处理时长（分钟级）远超任何 HTTP 超时预算。
 *
 * v1 的阶段顺序（**实际跑的就是这五步，见下方 STAGES**）：
 *   weld   —— 合并重合顶点（GLB 导出器常把顶点按面拆开，是体积大头）
 *   dedup  —— 去重复资源（材质/网格/mesh 副本）
 *   prune  —— 清掉没被引用的资源
 *   resample —— 动画/插值重采样
 *   draco  —— 几何压缩（播放端必须支持；不支持的浏览器要靠 M1-f 的兜底）
 *
 * ⚠ **刻意不做 simplify**（meshopt 网格简化）：它会改几何，而设计师卖的就是几何本身。
 *   所以本文件里没有 simplify，也别"顺手补上"——真要补，先想清楚重跑策略：
 *   参数版本进的是产物键名（PIPELINE_VERSION），而库里只存最终产物键，
 *   改参数 = 用户看到"模型突然变丑/变精细"，历史文件不会自动重跑。
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { weld, dedup, prune, resample, draco } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";

/** 加工参数版本（进产物键名，将来换参数重跑时新旧产物并存） */
export const PIPELINE_VERSION = "v1";

export async function makeIO() {
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "draco3d.decoder": await draco3d.createDecoderModule(),
      "draco3d.encoder": await draco3d.createEncoderModule(),
    });
}

/**
 * v1 阶段表。**实测依据**（2026-11-04，真件 4.35MB / 234 网格 / 10.5 万三角）：
 *   weld+dedup+prune+resample 合计只省 1.7%（4.56→4.48MB，~150ms）；
 *   draco(edgebreaker) 一刀到 14.7%（0.64MB，132ms）——体积收益几乎全在压缩这一步。
 * 刻意**不做 simplify**：它会改几何，而设计师卖的就是几何本身。
 */
export const STAGES = [
  ["weld", () => weld()],
  ["dedup", () => dedup()],
  ["prune", () => prune()],
  ["resample", () => resample()],
  ["draco", () => draco({ method: "edgebreaker" })],
];

/** 逐阶段跑，返回每阶段产物字节与耗时（bench 与生产共用同一条链，避免"测的和跑的不是一套"） */
export async function stagesFor(io, inputBytes) {
  const doc = await io.readBinary(inputBytes);
  const out = [{ stage: "read", bytes: inputBytes.length, ms: 0 }];
  let prev = inputBytes.length;
  for (const [name, fn] of STAGES) {
    const t = Date.now();
    await doc.transform(fn());
    const bytes = (await io.writeBinary(doc)).length;
    out.push({ stage: name, bytes, ms: Date.now() - t, delta: bytes - prev });
    prev = bytes;
  }
  return { doc, stages: out };
}

/** 分件数（2026-11-16 改件 PC 展示批）：场景顶层"子树含几何"的节点数。
 *  与播放端 PartInspect.collectParts 同口径（顶层含几何子节点），不用 listMeshes
 *  （dedup 会合并相同 mesh 资源，数出来比实际分件少）。无场景时回落 listMeshes。 */
export function piecesOf(doc) {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  if (!scene) return root.listMeshes().length;
  const hasMesh = (n) => (n.getMesh() ? true : n.listChildren().some(hasMesh));
  return scene.listChildren().filter(hasMesh).length;
}

/** 只读计数（存量回填用）：不跑加工链，只解析数分件 */
export async function countPieces(io, inputBytes) {
  const doc = await io.readBinary(inputBytes);
  return piecesOf(doc);
}

/** 生产入口：原始字节 → 展示档字节 + 统计 */
export async function processGlb(io, inputBytes) {
  const { doc, stages } = await stagesFor(io, inputBytes);
  const bytes = await io.writeBinary(doc);
  return {
    bytes,
    stages,
    stats: {
      inBytes: inputBytes.length,
      outBytes: bytes.length,
      meshes: doc.getRoot().listMeshes().length,
      pieces: piecesOf(doc),
      nodes: doc.getRoot().listNodes().length,
      materials: doc.getRoot().listMaterials().length,
    },
  };
}
