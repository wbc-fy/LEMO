/**
 * ============================================================
 *  全板件总览 · 平铺布局纯函数（M5-A）
 * ============================================================
 * 为什么存在：
 *   总览模式要把"模型盒内所有零件"平铺展示（用户 2026-10-18 需求），
 *   布局是与渲染无关的纯计算——零件按 runnerId 分组、组内货架式换行、
 *   整场居中，输出 partId → 世界坐标映射与包围盒。独立成模块便于
 *   单独调参与未来更换布局策略（如按零件类型分区）。
 * 职责：
 *   computeOverviewLayout(parts) → { posById, extent }。
 * 不管什么：
 *   不管布局如何被消费——PartMesh 拿 posById 做平铺目标位，
 *   ViewportModeRig 拿 extent 算相机取景距离；本模块零 three 依赖。
 * 分组约定：
 *   组序 = runnerId 在 parts 数组中的首次出现顺序（与 mock 数据
 *   runners 声明序一致）；无 runnerId 的零件按首次出现顺序归入"未分组"。
 */
import { partWorldSize, type SizedPart } from "./partGeometry";

export interface OverviewPart extends SizedPart {
  id: string;
  runnerId?: string;
}

/* ---------- 布局参数（世界单位，可按视觉效果调参） ---------- */
/** 同组内相邻零件的水平间距 */
const GAP_X = 0.55;
/** 组内换行的行间距 */
const GAP_Y = 0.7;
/** runner 组与组之间的垂直留白（视觉分组，代替 3D 组标题） */
const GROUP_GAP = 1.15;
/** 单行最大宽度：超过即组内换行（与装配视图 SCALE_X 半宽 3.1×2≈6.2 拉开，总览更舒展） */
const MAX_ROW_W = 9.5;

export interface OverviewLayout {
  /** partId → 平铺世界坐标（z 恒 0：全部零件立在同一展示平面上） */
  posById: Record<string, [number, number, number]>;
  /** 布局包围盒尺寸（含零件半宽/半高），供相机 fit 取景 */
  extent: { width: number; height: number };
}

/**
 * 计算总览平铺布局：按 runner 分组 → 组内货架式排布（左起、超宽换行）
 * → 组间垂直堆叠 → 整场平移到原点居中（与 OrbitControls target 对齐）。
 */
export function computeOverviewLayout(parts: OverviewPart[]): OverviewLayout {
  /* ---- 1. 按 runnerId 分组（保持零件声明序与组首现序） ---- */
  const groups: OverviewPart[][] = [];
  const groupIdx = new Map<string, number>();
  for (const p of parts) {
    const key = p.runnerId ?? "__ungrouped__";
    let gi = groupIdx.get(key);
    if (gi === undefined) {
      gi = groups.length;
      groupIdx.set(key, gi);
      groups.push([]);
    }
    groups[gi].push(p);
  }

  /* ---- 2. 组内货架式排布：y 从 0 向下生长（世界 y 向上为正） ---- */
  const raw = new Map<string, { x: number; y: number; w: number; h: number }>();
  let cursorY = 0; // 当前组顶边（向下为负）
  for (const group of groups) {
    let rowX = 0; // 当前行左起游标
    let rowH = 0; // 当前行高（= 行内最高零件）
    for (const p of group) {
      const { w, h } = partWorldSize(p);
      // 行内已有零件且加入本件会超宽 → 换行
      if (rowX > 0 && rowX + w > MAX_ROW_W) {
        cursorY -= rowH + GAP_Y;
        rowX = 0;
        rowH = 0;
      }
      raw.set(p.id, { x: rowX + w / 2, y: cursorY - h / 2, w, h });
      rowX += w + GAP_X;
      rowH = Math.max(rowH, h);
    }
    // 组收尾：吃掉最后一行的高度 + 组间留白
    cursorY -= rowH + GROUP_GAP;
  }

  /* ---- 3. 包围盒居中：整体平移使布局中心落在原点 ---- */
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of raw.values()) {
    minX = Math.min(minX, r.x - r.w / 2);
    maxX = Math.max(maxX, r.x + r.w / 2);
    minY = Math.min(minY, r.y - r.h / 2);
    maxY = Math.max(maxY, r.y + r.h / 2);
  }
  // 空零件数组防御（unavailable 模型不会进入工作台，双保险）
  if (!Number.isFinite(minX)) return { posById: {}, extent: { width: 1, height: 1 } };
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const posById: Record<string, [number, number, number]> = {};
  for (const [id, r] of raw) posById[id] = [r.x - cx, r.y - cy, 0];
  return { posById, extent: { width: maxX - minX, height: maxY - minY } };
}
