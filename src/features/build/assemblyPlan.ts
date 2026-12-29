import type { AssemblyStep, Part, Runner } from "@/lib/types";
import * as plan from "@lemo/assembly/assemblyPlan";

export { FINAL_OWNER, type RunnerProgress } from "@lemo/assembly/assemblyPlan";

// 旧入口绑定工作台完整类型，包内仅依赖分组所需的字段。
export type RunnerSequence = plan.RunnerSequence<AssemblyStep, Runner>;
export type AssemblyPlan = plan.AssemblyPlan<AssemblyStep, Runner>;
export const buildAssemblyPlan: (
  steps: AssemblyStep[],
  runners: Runner[],
  partsById: Record<string, Part>
) => AssemblyPlan = plan.buildAssemblyPlan;
export const defaultByPartOrder: (plan: AssemblyPlan) => string[] = plan.defaultByPartOrder;
export const isValidStepOrder: (order: unknown, steps: AssemblyStep[]) => order is string[] =
  plan.isValidStepOrder;
