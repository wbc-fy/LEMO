/**
 * 指南 30 工作台改版的锚点契约：
 * scripts/verify-3d.mjs 逐字依赖这些 aria-label / 文案（回归脚本不跟着改）。
 * 本测试锁住源码里的关键锚点，防止布局重构时误改导致 3D 回归脚本静默失效。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("工作台 aria 锚点（verify-3d 契约）", () => {
  const control = read("src/features/build/ControlBar.tsx");
  const workbench = read("src/features/build/Workbench.tsx");

  it("步骤按钮与主按钮文案保持", () => {
    for (const anchor of ['aria-label="上一步"', 'aria-label="下一步"', 'aria-label="安装当前零件"', 'aria-label="跳过至结尾"']) {
      expect(control).toContain(anchor);
    }
    expect(control).toContain('aria-label={primaryLabel}');
  });

  it("时间轴与速度 chip 保持", () => {
    expect(control).toContain('aria-label="拼装步骤时间轴"');
    expect(control).toContain("播放速度 ${speed} 倍，点击切换");
  });

  it("水口标记与全板件总览仍在工作台内（改版后移入视窗角标）", () => {
    expect(workbench).toContain("水口标记");
    expect(workbench).toContain('aria-label="全板件总览"');
    expect(workbench).toContain('aria-label="3D 装配视窗"');
  });
});
