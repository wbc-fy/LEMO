/**
 * ============================================================
 * 3D 标注桥：Canvas 内（写入方）与 Canvas 外（注册方）的共享件
 * ============================================================
 * 为什么存在：
 *   自研标注层由两端协作——Canvas 外的 LabelLayer 一次渲染标注 DOM
 *   并把锚点 div 注册进桥；Canvas 内的 PartMesh 在 useFrame 里把零件
 *   锚点的世界坐标投影成屏幕坐标，经桥直写 transform / visibility。
 *   两端必须共享同一份类型与投影实现，独立成模块消除两组件互相引用。
 * 不管什么：
 *   不管标注 DOM 的渲染（LabelLayer.tsx）与动画驱动（PartMesh.tsx）；
 *   本模块只有类型 + 一个纯函数式投影写入器，无 React 依赖。
 * 为什么不用 drei Html 的完整论证见 Viewport3D.tsx 头注「自研 3D 标注层」。
 */
import type { MutableRefObject } from "react";
import * as THREE from "three";

/** 标注桥条目：partId → 该零件的标注/徽标锚点 DOM（由 LabelLayer 注册，PartMesh 写入） */
export interface LabelEntry {
  label?: HTMLDivElement | null;
  badge?: HTMLDivElement | null;
}
export type LabelBridge = MutableRefObject<Map<string, LabelEntry>>;

/** 投影用临时向量（模块级复用，useFrame 内同步使用，无并发问题） */
const _projectVec = new THREE.Vector3();

/** 把一个零件局部锚点投影到屏幕并写入锚点 div；不可见/相机背后时隐藏。
 *  投影数学与 drei Html 的 defaultCalculatePosition 等价（NDC → 像素）。 */
export function syncAnchor(
  el: HTMLDivElement | null | undefined,
  isVisible: boolean,
  group: THREE.Group,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  camera: THREE.Camera,
  sizeW: number,
  sizeH: number,
) {
  if (!el) return;
  if (!isVisible) {
    if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
    return;
  }
  group.updateWorldMatrix(true, false);
  _projectVec.set(offsetX, offsetY, offsetZ).applyMatrix4(group.matrixWorld).project(camera);
  if (_projectVec.z > 1) {
    // 相机背后：隐藏（与原 Html 的 isObjectBehindCamera 行为一致）
    el.style.visibility = "hidden";
    return;
  }
  const x = Math.round((_projectVec.x * 0.5 + 0.5) * sizeW);
  const y = Math.round((-_projectVec.y * 0.5 + 0.5) * sizeH);
  el.style.visibility = "visible";
  el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
}
