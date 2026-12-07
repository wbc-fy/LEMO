/**
 * ============================================================
 * 工作台视口交互状态（zustand store）
 * ============================================================
 * 为什么引入 zustand：
 *   R3F 的 <Canvas> 内部组件树与外层 DOM UI（HUD/抽屉/信息浮层）
 *   需要共享「选中零件 / 悬停 / 水口开关 / 爆炸视图」等视口状态。
 *   用 props 逐层钻进 Canvas 会导致大量重渲染与样板代码；
 *   zustand 提供跨层订阅 + Canvas 外可直接读写（getState）的能力，
 *   且与 @react-three/fiber 同属 pmndrs 生态，天然契合。
 *
 * 注意：拼装进度状态机（stepIndex/playing/speed/mode）保留在同目录
 *   useBuildSession.ts 内（单一职责：视口交互 vs 装配流程；2026-10
 *   模块化重构前位于 Workbench.tsx），本 store 只管视口表现层。
 */
import { create } from "zustand";

/** 爆炸视图时零件位置的外扩系数（2D 回退层与 3D 场景共用） */
export const EXPLODE_FACTOR = 1.35;

interface WorkbenchViewState {
  /** 当前选中的零件 ID（点击零件/抽屉列表双向同步） */
  selectedPartId: string | null;
  /** 3D 场景中鼠标悬停的零件 ID */
  hoveredPartId: string | null;
  /** 水口标记开关（规范 §06.4） */
  showGates: boolean;
  /** 爆炸视图开关（规范 §06.4） */
  explode: boolean;
  /** 视图模式（M5-A）：assembly=装配位视图 / overview=全板件总览平铺。
   *  纯视口态不进存档——看盒内零件不是拼装进度 */
  viewMode: "assembly" | "overview";
  /** 底部抽屉把手正在被拖动（2026-12-07 性能专项）：
   *  3D 视口只在 DragLayer 里按这个标志切 R3F frameloop（拖动期间停渲染），
   *  不经过 React 渲染——拖动再快也不会引起场景树重渲染。 */
  drawerDragging: boolean;

  /** 点击零件：已选中则取消（与 2D 版行为一致） */
  toggleSelect: (id: string) => void;
  select: (id: string | null) => void;
  setHovered: (id: string | null) => void;
  setShowGates: (v: boolean) => void;
  toggleGates: () => void;
  toggleExplode: () => void;
  /** 切换总览/装配视图；进入总览强制关闭爆炸（平铺位不受爆炸系数影响，
   *  且避免返回装配时零件突然外扩的语义混乱） */
  toggleViewMode: () => void;
  /** 抽屉拖动开始/结束（唯一写入方是 WorkbenchDrawer 的把手手势） */
  setDrawerDragging: (v: boolean) => void;
  /** 重置进度时清空视口交互态 */
  reset: () => void;
}

export const useWorkbenchView = create<WorkbenchViewState>((set) => ({
  selectedPartId: null,
  hoveredPartId: null,
  showGates: true,
  explode: false,
  viewMode: "assembly",
  drawerDragging: false,

  toggleSelect: (id) =>
    set((s) => ({ selectedPartId: s.selectedPartId === id ? null : id })),
  select: (id) => set({ selectedPartId: id }),
  setHovered: (id) => set({ hoveredPartId: id }),
  setShowGates: (v) => set({ showGates: v }),
  toggleGates: () => set((s) => ({ showGates: !s.showGates })),
  toggleExplode: () => set((s) => ({ explode: !s.explode })),
  toggleViewMode: () =>
    set((s) =>
      s.viewMode === "overview"
        ? { viewMode: "assembly" }
        : { viewMode: "overview", explode: false },
    ),
  setDrawerDragging: (v) => set({ drawerDragging: v }),
  reset: () =>
    set({
      selectedPartId: null,
      hoveredPartId: null,
      explode: false,
      viewMode: "assembly",
    }),
}));
