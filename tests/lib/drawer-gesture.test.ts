import { describe, expect, it } from "vitest";
import { resolveDrawerDrag } from "../../src/components/ui/drawerGesture";

describe("全站底部抽屉拖动", () => {
  it("从标签栏或常规高度一次上拉到全屏", () => {
    expect(resolveDrawerDrag("collapsed", -40, 300)).toBe("full");
    expect(resolveDrawerDrag("open", -40, 300)).toBe("full");
    expect(resolveDrawerDrag("full", -200, 300)).toBe("full");
  });

  it("下拉先还原，再收起，短促甩动也能触发", () => {
    expect(resolveDrawerDrag("full", 28, 300)).toBe("open");
    expect(resolveDrawerDrag("open", 28, 300)).toBe("collapsed");
    expect(resolveDrawerDrag("full", 16, 24)).toBe("open");
    expect(resolveDrawerDrag("open", -16, 24)).toBe("full");
    expect(resolveDrawerDrag("collapsed", 200, 300)).toBe("collapsed");
  });

  it("小幅抖动和短距离慢拖不换档", () => {
    for (const level of ["collapsed", "open", "full"] as const) {
      expect(resolveDrawerDrag(level, -39, 400)).toBe(level);
      expect(resolveDrawerDrag(level, 27, 400)).toBe(level);
      expect(resolveDrawerDrag(level, 10, 1)).toBe(level);
    }
  });
});
