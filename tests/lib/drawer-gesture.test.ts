/**
 * 工作台抽屉拖拽层级的纯函数契约：
 * 上拉升档 / 下拉降档 / 阈值内不动 / 下拖阻尼。
 */
import { describe, expect, it } from "vitest";
import {
  DRAWER_DRAG_THRESHOLD,
  drawerDragPreview,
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

  it("向下拖带 30% 阻尼，向上不衰减", () => {
    expect(drawerDragPreview(100)).toBe(30);
    expect(drawerDragPreview(-100)).toBe(-100);
    expect(drawerDragPreview(0)).toBe(0);
  });
});
