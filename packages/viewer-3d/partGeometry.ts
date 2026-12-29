/**
 * ============================================================
 *  零件世界尺寸公式（3D 视口共享几何底座）—— M5-A 提取
 * ============================================================
 * 为什么存在：
 *   PartMesh 的装配位与 overviewLayout 的总览平铺位必须使用同一套
 *   尺寸换算公式，否则同一零件在两种视图下大小不一致（平铺间距按
 *   一套公式算、网格却按另一套画）。提取为共享模块保证公式单源。
 * 职责：
 *   Part.size（px）→ 世界单位换算（截面 w/h、厚度 d、圆角半径）。
 * 不管什么：
 *   不管零件位置——装配位映射常量（SCALE_X/SCALE_Y）在 PartMesh.tsx，
 *   平铺位布局算法在 overviewLayout.ts。
 */
export interface SizedPart {
  size?: { w: number; h: number };
}

/** px → 世界单位除数：零件截面尺寸 = 像素尺寸 ÷ 26（视觉调参基准值） */
export const SIZE_DIV = 26;

/**
 * 零件世界尺寸：w/h 为截面（0.24 下限防零件消失），
 * 厚度 d 由截面短边派生（42%，夹在 [0.16, 0.55]），圆角取三者最小值的 30%。
 * 公式原居 PartMesh.tsx geo memo，M5-A 提取至此处（行为逐字等价）。
 */
export function partWorldSize(part: SizedPart) {
  const w = Math.max(0.24, (part.size?.w ?? 40) / SIZE_DIV);
  const h = Math.max(0.24, (part.size?.h ?? 30) / SIZE_DIV);
  const depth = Math.min(w, h) * 0.42;
  const d = Number.isNaN(depth) ? 0.16 : Math.min(0.55, Math.max(0.16, depth));
  return { w, h, d, radius: Math.min(w, h, d) * 0.3 };
}
