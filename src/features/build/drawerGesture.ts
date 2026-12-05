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

export function drawerLevel(open: boolean, full: boolean): DrawerLevel {
  if (!open) return "collapsed";
  return full ? "full" : "open";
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

/** 拖拽中的预览位移：向下阻尼 30%，向上按实际位移（少量向上即可见反馈） */
export function drawerDragPreview(dy: number): number {
  return dy > 0 ? Math.round(dy * 0.3) : dy;
}
