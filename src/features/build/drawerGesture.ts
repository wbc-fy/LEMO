/**
 * 工作台底部抽屉的拖拽层级（纯函数，单测见 tests/lib/drawer-gesture.test.ts）。
 *
 * 三档：
 * - collapsed：只剩标签行（点标签可展开）
 * - open：默认展开高度（≈42dvh，概念图「底边栏状态」）
 * - full：上拉占满（≈88dvh，面板内容全屏可读）
 *
 * 手势：上拉升一档、下拉降一档；位移未过阈值不动（防误触）。
 * 拖拽过程中的预览位移带阻尼：收起态再往下拉只给 30% 位移，避免拖出空白。
 */
export type DrawerLevel = "collapsed" | "open" | "full";

/** 触发换档的最小位移（px）；触摸/鼠标同一阈值 */
export const DRAWER_DRAG_THRESHOLD = 56;

/** 拖拽预览位移的上下限（px）。
 *  抽屉只做"跟手提示"，不做真实高度跟随——上拉最多浮起 24px、下拉最多沉 32px，
 *  松手立刻换档归位。**不做整段位移**：一旦松手事件丢失，整段位移会把抽屉
 *  卡在半空、露出后面的控制条（2026-12-05 实况截图踩到过）。 */
export const DRAWER_PREVIEW_UP = 24;
export const DRAWER_PREVIEW_DOWN = 32;

export function drawerLevel(open: boolean, full: boolean): DrawerLevel {
  if (!open) return "collapsed";
  return full ? "full" : "open";
}

/** 各档的面板铺满高度（占视口比例）：收起=内容自适应，展开固定 42dvh，占满 88dvh。
 *  **必须是固定值而不是内容撑高**：四个面板内容多少差很多，若让内容决定高度，
 *  拖到展开后切面板会让抽屉覆盖范围忽大忽小（2026-12-05 用户报障）。 */
export const DRAWER_HEIGHT: Record<DrawerLevel, string> = {
  collapsed: "auto",
  open: "42dvh",
  full: "88dvh",
};

export function drawerHeightCss(level: DrawerLevel): string {
  return DRAWER_HEIGHT[level];
}

export function isDrawerOpen(level: DrawerLevel): boolean {
  return level !== "collapsed";
}

/** 松手后落到哪一档：上拉升档、下拉降档，未过阈值保持原档 */
export function resolveDrawerDrag(level: DrawerLevel, dy: number): DrawerLevel {
  if (dy <= -DRAWER_DRAG_THRESHOLD) {
    if (level === "collapsed") return "open";
    if (level === "open") return "full";
    return "full";
  }
  if (dy >= DRAWER_DRAG_THRESHOLD) {
    if (level === "full") return "open";
    if (level === "open") return "collapsed";
    return "collapsed";
  }
  return level;
}

/**
 * 拖拽中的预览位移（纯函数，带单测）：
 * - 先按方向阻尼（向下 30%），再夹在 [-DRAWER_PREVIEW_UP, DRAWER_PREVIEW_DOWN]
 * - 因此无论手指拖多远，抽屉最多浮起/沉下一小段，松手必归位
 */
export function drawerDragPreview(dy: number): number {
  const damped = dy > 0 ? dy * 0.3 : dy;
  const clamped = Math.max(-DRAWER_PREVIEW_UP, Math.min(DRAWER_PREVIEW_DOWN, damped));
  return Math.round(clamped);
}
