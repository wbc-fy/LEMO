/**
 * 工作台抽屉拖拽层级的纯函数契约：
 * 上拉升档 / 下拉降档 / 阈值内不动 / 下拖阻尼。
 */
import { describe, expect, it } from "vitest";
import {
  DRAWER_DRAG_THRESHOLD,
  DRAWER_HEIGHT,
  DRAWER_PREVIEW_DOWN,
  DRAWER_PREVIEW_UP,
  drawerDragPreview,
  drawerHeightCss,
  drawerLevel,
  isDrawerOpen,
  resolveDrawerDrag,
} from "../../src/features/build/drawerGesture";

describe("resolveDrawerDrag", () => {
  it("上拉越过阈值逐级升档：collapsed → open → full", () => {
    expect(resolveDrawerDrag("collapsed", -DRAWER_DRAG_THRESHOLD)).toBe("open");
    expect(resolveDrawerDrag("open", -DRAWER_DRAG_THRESHOLD)).toBe("full");
    expect(resolveDrawerDrag("full", -200)).toBe("full");
  });

  it("下拉越过阈值逐级降档：full → open → collapsed", () => {
    expect(resolveDrawerDrag("full", DRAWER_DRAG_THRESHOLD)).toBe("open");
    expect(resolveDrawerDrag("open", DRAWER_DRAG_THRESHOLD)).toBe("collapsed");
    expect(resolveDrawerDrag("collapsed", 200)).toBe("collapsed");
  });

  it("阈值内不动（防误触）", () => {
    for (const level of ["collapsed", "open", "full"] as const) {
      expect(resolveDrawerDrag(level, DRAWER_DRAG_THRESHOLD - 1)).toBe(level);
      expect(resolveDrawerDrag(level, -(DRAWER_DRAG_THRESHOLD - 1))).toBe(level);
    }
  });
});

describe("层级派生与预览阻尼", () => {
  it("open/full 布尔 → 三档", () => {
    expect(drawerLevel(false, false)).toBe("collapsed");
    expect(drawerLevel(true, false)).toBe("open");
    expect(drawerLevel(true, true)).toBe("full");
    expect(isDrawerOpen("open")).toBe(true);
    expect(isDrawerOpen("collapsed")).toBe(false);
  });

  it("向下拖带 30% 阻尼，向上不衰减（并被夹在预览上限内）", () => {
    expect(drawerDragPreview(100)).toBe(30);
    expect(drawerDragPreview(400)).toBe(DRAWER_PREVIEW_DOWN);
    expect(drawerDragPreview(-100)).toBe(-DRAWER_PREVIEW_UP);
    expect(drawerDragPreview(0)).toBe(0);
  });

  it("预览位移被夹在小范围：拖多远都不会让抽屉飞走", () => {
    for (const dy of [-1200, -300, -80, -10, 10, 80, 300, 1200]) {
      const preview = drawerDragPreview(dy);
      expect(preview).toBeGreaterThanOrEqual(-DRAWER_PREVIEW_UP);
      expect(preview).toBeLessThanOrEqual(DRAWER_PREVIEW_DOWN);
    }
    /* 小位移仍按实际值跟手（向下有 30% 阻尼） */
    expect(drawerDragPreview(-12)).toBe(-12);
    expect(drawerDragPreview(20)).toBe(6);
  });

  it("高度由档位固定：同一档切换面板不会改变覆盖范围", () => {
    expect(drawerHeightCss("collapsed")).toBe("auto");
    expect(drawerHeightCss("open")).toBe(DRAWER_HEIGHT.open);
    expect(drawerHeightCss("full")).toBe(DRAWER_HEIGHT.full);
    /* 展开/占满必须是固定值（不是 auto），否则内容多少会撑高抽屉 */
    expect(drawerHeightCss("open")).toMatch(/dvh$/);
    expect(drawerHeightCss("full")).toMatch(/dvh$/);
    expect(parseFloat(drawerHeightCss("full"))).toBeGreaterThan(parseFloat(drawerHeightCss("open")));
  });
});
