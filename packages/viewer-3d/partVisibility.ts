/**
 * 零件可见性目标（纯函数，供 PartMesh 与回归测试共用）。
 *
 * 2026-12-07 真机/WebView 回归：Android 开启“移除动画”后
 * `prefers-reduced-motion=reduce`，旧实现把 should-show 的零件也置 0，
 * 预拼装工作台整场空白。这里把“目标可见性”和“是否做过渡动画”拆开：
 * reducedMotion 只跳过过渡，不改变 appear/fly 的目标值。
 */
export interface PartVisibilityInput {
  installed: boolean;
  ghost: boolean;
  overview: boolean;
  /** 仅用于调用方决定是否做过渡；不参与目标可见性计算。 */
  reducedMotion: boolean;
}

export interface PartVisibilityTarget {
  /** 0=隐藏，1=可见；由装配态/幽灵态/总览态决定。 */
  appear: number;
  /** 飞入进度目标；可见件为 1，隐藏件为 0。 */
  fly: number;
  /** 总览平铺目标；assembly=0，overview=1。 */
  layout: number;
}

export function partVisibilityTarget(input: PartVisibilityInput): PartVisibilityTarget {
  const shown = input.installed || input.ghost || input.overview;
  const visible = shown ? 1 : 0;
  return {
    appear: visible,
    fly: visible,
    layout: input.overview ? 1 : 0,
  };
}
