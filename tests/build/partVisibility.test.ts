import { describe, expect, it } from "vitest";
import { partVisibilityTarget } from "../../src/features/build/partVisibility";

/**
 * 2026-12-07 回归：Android 开启“移除动画”时 reducedMotion=true。
 * 旧实现把 should-show 的零件也归零，预拼装工作台整场空白。
 */
describe("partVisibilityTarget", () => {
  it("reduced-motion 下幽灵件/已装件仍然可见（appear=1）", () => {
    expect(partVisibilityTarget({ installed: false, ghost: true, overview: false, reducedMotion: true }).appear).toBe(1);
    expect(partVisibilityTarget({ installed: true, ghost: false, overview: false, reducedMotion: true }).appear).toBe(1);
    expect(partVisibilityTarget({ installed: false, ghost: false, overview: true, reducedMotion: true }).appear).toBe(1);
  });

  it("reduced-motion 只跳过过渡，不改变隐藏件的目标", () => {
    const hidden = partVisibilityTarget({ installed: false, ghost: false, overview: false, reducedMotion: true });
    expect(hidden).toEqual({ appear: 0, fly: 0, layout: 0 });
  });

  it("总览模式 layout=1，装配模式 layout=0", () => {
    expect(partVisibilityTarget({ installed: true, ghost: false, overview: true, reducedMotion: false }).layout).toBe(1);
    expect(partVisibilityTarget({ installed: true, ghost: false, overview: false, reducedMotion: false }).layout).toBe(0);
  });

  it("正常动画路径与 reduced-motion 的可见目标一致（差异只在过渡）", () => {
    const input = { installed: false, ghost: true, overview: false } as const;
    expect(partVisibilityTarget({ ...input, reducedMotion: false })).toEqual(
      partVisibilityTarget({ ...input, reducedMotion: true }),
    );
  });
});
