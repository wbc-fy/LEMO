"use client";

/**
 * ============================================================
 * 零件改色覆盖表（预拼装工作台，跨 Canvas/DOM 两层共享）
 * ============================================================
 * 为什么存在：
 *   用户要能逐个零件重涂配色。这是"用户数据"而不是"视口态"，
 *   所以不塞进 workbenchStore（那个 store 的头注声明只管视口表现层，
 *   且 reset() 语义=清空视口交互态，不该顺手抹掉用户染的颜色）。
 *   同时它必须能被 Canvas 内的 PartMesh 在 useFrame 里零重渲染地读到，
 *   所以用 zustand 而不是 React state。
 * 持久化口径（2026-10-29 决策）：
 *   按型号存 localStorage，刷新/下次进来还在，但不进 build_sessions、
 *   不动 PocketBase 迁移——完全复刻 favorites.ts 的先例：将来要同步
 *   服务器只换 persist() 这一层，组件与 store 零改动。
 * 为什么写档放在 action 里而不是消费方：
 *   三个写入入口（浮层色板/自定义取色/恢复原色）若各自记得落盘，
 *   漏一个就是"改了色刷新就没了"的假成功；收在 store 里不可能漏。
 * 整件重涂语义：
 *   一个零件只有一个颜色值。多图元零件（本机 234 件里 28 件）由
 *   realAssets.applyPartColor 把颜色覆盖到该件全部子材质，
 *   恢复原色则逐份 copy 回各自记录下来的 baseColor。
 */
import { create } from "zustand";
import { storageKeys } from "@/lib/config";
import { storageGet, storageSet } from "@/lib/utils";

/** 色板：素组/喷涂语境下的模型常用色（顺序即浮层里的展示顺序） */
export interface PartColorSwatch {
  name: string;
  hex: string;
}

export const PART_COLOR_PALETTE: PartColorSwatch[] = [
  { name: "高达白", hex: "#eef0f2" },
  { name: "浅灰", hex: "#c6c9cd" },
  { name: "中灰", hex: "#8b8f95" },
  { name: "深灰", hex: "#4d5158" },
  { name: "骨架黑", hex: "#23262b" },
  { name: "军红", hex: "#b8322c" },
  { name: "橙", hex: "#e07c26" },
  { name: "黄", hex: "#eac435" },
  { name: "金", hex: "#b4913c" },
  { name: "绿", hex: "#3d8a52" },
  { name: "蓝", hex: "#2f5aa8" },
  { name: "紫", hex: "#6a4d9c" },
  { name: "粉", hex: "#d98aa6" },
];

/** 存档形状：型号 id → 零件 id → 十六进制色值 */
type ColorByModel = Record<string, Record<string, string>>;

interface PartColorState {
  /** 当前已 hydrate 的型号（写档的归属键；null=尚未挂载工作台） */
  modelId: string | null;
  /** 型号内的改色覆盖表：零件 id → 色值；缺省即"保持原色" */
  colorById: Record<string, string>;
  /** 切型号/进工作台时从本机档位恢复（纯读，不改档） */
  hydrate: (modelId: string) => void;
  setColor: (partId: string, hex: string) => void;
  /** 恢复原色：从覆盖表移除该件，渲染层据此 copy 回 baseColor */
  clearColor: (partId: string) => void;
}

/** 读取某型号档内的全部改色（SSR 与坏档均回落空表） */
function readModelColors(modelId: string): Record<string, string> {
  return storageGet<ColorByModel>(storageKeys.buildPartColors, {})[modelId] ?? {};
}

/** 写回某型号档（合并进全量键，保留其它型号的配色） */
function persist(modelId: string | null, colorById: Record<string, string>): void {
  if (!modelId) return;
  const all = storageGet<ColorByModel>(storageKeys.buildPartColors, {});
  storageSet(storageKeys.buildPartColors, { ...all, [modelId]: colorById });
}

export const usePartColors = create<PartColorState>((set, get) => ({
  modelId: null,
  colorById: {},

  hydrate: (modelId) => set({ modelId, colorById: readModelColors(modelId) }),

  setColor: (partId, hex) => {
    const colorById = { ...get().colorById, [partId]: hex };
    set({ colorById });
    persist(get().modelId, colorById);
  },

  clearColor: (partId) => {
    const next = { ...get().colorById };
    delete next[partId];
    set({ colorById: next });
    persist(get().modelId, next);
  },
}));
