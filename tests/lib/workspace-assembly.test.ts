import { expect, it } from "vitest";
import * as plan from "@lemo/assembly/assemblyPlan";
import * as legacy from "@/features/build/assemblyPlan";

it("旧工作台复用共享装配计划和顺序校验", () => {
  expect(legacy.buildAssemblyPlan).toBe(plan.buildAssemblyPlan);
  expect(legacy.defaultByPartOrder).toBe(plan.defaultByPartOrder);
  expect(legacy.isValidStepOrder).toBe(plan.isValidStepOrder);
  expect(legacy.FINAL_OWNER).toBe("final");
});

it("按板件声明顺序排列，保留组内顺序及元数据，跨组和无归属步骤最后总装", () => {
  const runners = ["B", "C", "A"].map((id) => ({ id, name: "板件" + id }));
  const steps = [
    { id: "join", partIds: ["a", "b"] },
    { id: "a1", partIds: ["a", "missing"] },
    { id: "empty", partIds: [] },
    { id: "b1", partIds: ["b"] },
    { id: "unknown", partIds: ["x"] },
    { id: "a2", partIds: ["a"] },
  ].map((step, index) => ({ ...step, index }));
  const result = plan.buildAssemblyPlan(steps, runners, {
    a: { runnerId: "A" }, b: { runnerId: "B" }, x: { runnerId: "X" },
  });
  expect(result.runnerSequences.map((group) => group.runner.name)).toEqual(["板件B", "板件A"]);
  expect(result.runnerSequences[1].steps[0].index).toBe(1);
  expect(result.ownerByStepId).toEqual({
    join: "final", a1: "A", empty: "final", b1: "B", unknown: "final", a2: "A",
  });
  const order = plan.defaultByPartOrder(result);
  expect(order).toEqual(["b1", "a1", "a2", "join", "empty", "unknown"]);
  expect(plan.isValidStepOrder(order, steps)).toBe(true);
});

it("拒绝重复、缺失、未知或格式错误的存档顺序", () => {
  for (const order of [["a", "a"], ["a"], ["a", "c"], ["a", 2], null]) {
    expect(plan.isValidStepOrder(order, [{ id: "a" }, { id: "b" }])).toBe(false);
  }
  expect(plan.isValidStepOrder([], [])).toBe(true);
});
