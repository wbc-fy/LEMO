/**
 * M1-g 摆位编辑器常量（PLAN §2 决策11：通用展示支架 + 设计师自摆位存 transform）。
 * 单位 = "支架单位"：支架底座半径 0.6、环高 1.2，设计师件的绝对尺度未知，
 * 摆位与缩放都是相对这套抽象形体说的（绕开 IP，几何程序化生成，无资产管线）。
 * 存储形状与 schemas.ts 的 modPlacementSchema 镜像；消费端一律先 clampPlacement
 * 再进场景——写规则是本人，但 REST 能写进任何数字，场景不能被一行脏数据带崩。
 */
import type { ModPlacement } from "@/lib/types";

export const STAND_VERSION = 1;

/** 支架几何（DisplayStand 与取景共用）：底座高 0.06、杆顶 1.16、环心 1.2 */
export const STAND = {
  baseRadius: 0.6,
  baseHeight: 0.06,
  rodTop: 1.16,
  ringY: 1.2,
} as const;

export const DEFAULT_PLACEMENT: ModPlacement = {
  p: [0, STAND.ringY, 0],
  r: [0, 0, 0],
  s: 1,
  standV: STAND_VERSION,
};

/** 滑杆边界（编辑器 UI）：位移/缩放是支架单位，旋转在 UI 上走角度、存储走弧度 */
export const SLIDER_BOUNDS = {
  pX: [-1.5, 1.5] as const,
  pY: [0, 2.5] as const,
  pZ: [-1.5, 1.5] as const,
  deg: [-180, 180] as const,
  s: [0.05, 5] as const,
} as const;

/** 消费端夹取边界：比滑杆宽一个量级——手滑存了滑杆外的值也不至于炸相机 */
export const CLAMP_BOUNDS = {
  p: 10,
  deg: 360,
  s: [0.01, 20] as const,
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampPlacement(pl: ModPlacement): ModPlacement {
  const num = (v: unknown, fb: number) => (typeof v === "number" && Number.isFinite(v) ? v : fb);
  const P = CLAMP_BOUNDS.p;
  const D = (CLAMP_BOUNDS.deg * Math.PI) / 180;
  return {
    p: [clamp(num(pl.p?.[0], 0), -P, P), clamp(num(pl.p?.[1], STAND.ringY), -P, P), clamp(num(pl.p?.[2], 0), -P, P)],
    r: [clamp(num(pl.r?.[0], 0), -D, D), clamp(num(pl.r?.[1], 0), -D, D), clamp(num(pl.r?.[2], 0), -D, D)],
    s: clamp(num(pl.s, 1), CLAMP_BOUNDS.s[0], CLAMP_BOUNDS.s[1]),
    standV: Number.isFinite(pl.standV) ? Math.trunc(pl.standV) : STAND_VERSION,
  };
}

export const degToRad = (d: number) => (d * Math.PI) / 180;
export const radToDeg = (r: number) => (r * 180) / Math.PI;
