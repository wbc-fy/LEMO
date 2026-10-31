/**
 * ============================================================
 *  真 3D 分件资产接入层（M5-B）
 * ============================================================
 * 为什么存在：
 *   视口原先用 RoundedBox 当零件占位。Blender 侧导出管线
 *   （scripts/blender/export_parts.py）跑通后，零件换成真网格。
 *   本模块只做一件事：把 GLB 里的节点按名字配到 Part 上，
 *   并保证**每个零件持有自己那份材质**。
 * 为什么必须克隆材质：
 *   导出包只有 32 个材质却被 234 件共用。PartMesh 的幽灵脉冲、
 *   飞入淡入、选中发光都是改材质属性（opacity/emissiveIntensity），
 *   不克隆就会让所有同材质零件一起闪。几何不用克隆——GLB 里
 *   234 个节点各自一份 geometry，且全部是单位变换（导出时已把
 *   几何烘到自身原点），所以直接挂进 PartMesh 的 group 即落装配位。
 * 配对为什么用名字重建而不给 Part 加字段：
 *   GLB 节点名 = Blender 物体全名 = `PART_<编号>_<零件名>`，
 *   而 code/name 已是 Part 的现有字段，拼回去即无损。
 *   加字段要走 LESSONS §四 11 站 checklist，不值得。
 * 不管什么：
 *   不管动画与交互（全在 PartMesh），不管取景（ViewportModeRig）。
 */
import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { Part } from "@/lib/types";

/** 已导出真资产的型号 → GLB 路径。不在表里的型号（lm02/lm03）继续用色块。
 *  NEXT_PUBLIC_ASSETS_BASE 构建期内联：空 = 同源 /models（现状）；填 CDN 域名 =
 *  大文件走 CDN 不再挤 3 Mbps 出口（PLAN v2 阶段 0-4）。改值必须重建 web。 */
const ASSETS_BASE = process.env.NEXT_PUBLIC_ASSETS_BASE ?? "";

export const REAL_ASSET_URL: Record<string, string> = {
  lm01: `${ASSETS_BASE}/models/lm01/parts.glb`,
};

/** Part → GLB 节点名（与导出脚本写进节点名的规则同源） */
export const glbNodeName = (part: Part) => `PART_${part.code}_${part.name}`;

export interface PartAsset {
  /** 克隆过的节点：单图元零件是 Mesh，多图元零件是 Group（子级为各图元） */
  object: THREE.Object3D;
  /** 该零件的全部材质（多图元会有多份），动画逐份驱动 */
  materials: THREE.MeshStandardMaterial[];
  /** 各材质的出厂色（与 materials 同序）：零件"恢复原色"的基准，
   *  必须在克隆当下抓取——一旦被改色覆盖就再也问不回来了 */
  baseColors: THREE.Color[];
}

export type PartAssetMap = Record<string, PartAsset>;

/**
 * 整件重涂：把 hex 覆盖到该零件的**全部**子材质；传 null 逐份还原出厂色。
 * 只动 color，不动 roughness/metalness——金属件染白会带金属光泽，
 * 这是"素色板件换色"的语义边界，不做配色引擎。
 */
export function applyPartColor(asset: PartAsset, hex: string | null): void {
  asset.materials.forEach((m, i) => {
    if (hex) m.color.set(hex);
    else m.color.copy(asset.baseColors[i]);
  });
}

/**
 * 加载 GLB 并建「节点名 → 可渲染对象 + 该件独占材质列表」索引。
 * ⚠ 必须按**顶层节点**取，不能 traverse 找 mesh.name：
 *   GLTFLoader 给节点用的是物体名（PART_A01_头01），而多材质零件被拆成
 *   多个图元后，子 mesh 的名字来自 Blender 的**数据块名**（Material2051），
 *   按 mesh 名收集会整件漏掉（本机 234 件里有 28 件是这种）。
 */
export function usePartAssets(url: string): PartAssetMap {
  const gltf = useGLTF(url);
  return useMemo(() => {
    const map: PartAssetMap = {};
    for (const node of gltf.scene.children) {
      if (!node.name.startsWith("PART_")) continue;
      const object = node.clone(true);
      const materials: THREE.MeshStandardMaterial[] = [];
      const baseColors: THREE.Color[] = [];
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const srcs = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clones = srcs.map((s) => {
          const c = (s as THREE.MeshStandardMaterial).clone();
          /* 选中/悬停发光是改 emissiveIntensity，GLB 材质默认 emissive 为黑，
             不预置颜色则发光不可见——颜色与色块版保持一致 */
          c.emissive = new THREE.Color("#2e65cf");
          c.emissiveIntensity = 0;
          return c;
        });
        mesh.material = clones.length === 1 ? clones[0] : clones;
        /* materials 与 baseColors 必须同序追加：applyPartColor 按下标还原 */
        for (const c of clones) {
          materials.push(c);
          baseColors.push(c.color.clone());
        }
      });
      map[node.name] = { object, materials, baseColors };
    }
    return map;
  }, [gltf]);
}
