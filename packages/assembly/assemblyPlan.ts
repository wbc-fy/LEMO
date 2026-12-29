/**
 * ============================================================
 * 装配计划推导（M5-B）：步骤序列 → 部位子序列 + 总装序列
 * ============================================================
 * 为什么存在：
 *   「按部位自由拼装」需要把线性步骤按部位（runner）分组，但数据
 *   契约（types.ts）没有、也不应新增"部位归属"字段——分组可由既有
 *   数据纯推导：步骤 partIds 全部属于同一 runner = 该部位的步骤；
 *   跨 runner（物理上必须等两边零件都到位）或 partIds 为空（坏数据
 *   防御，保守归总装）= 总装步骤。零数据模型改动，旧型号零迁移。
 *   lm01 实证：rA={s3,s4}、rB={s5,s6,s7}、rC={s1,s8}、总装={s2}；
 *   lm02 实证：rB={s1}、rA={s2,s3}、总装=∅（总装序列允许为空）。
 * 职责：
 *   纯函数推导（无状态、无副作用、无渲染）+ stepOrder 排列合法性
 *   校验（存档恢复与运行时防御共用同一判据）。
 * 不管什么：
 *   不管进度状态（stepIndex/byPartOrder 归 useBuildSession）；
 *   不管部位间隐性物理依赖（如 lm02 s2"与履带组卡接"）——由步骤
 *   hint 文案提示用户，MVP 不建依赖图（设计裁决 D1）。
 */
interface Step {
  id: string;
  partIds: string[];
}

interface Runner {
  id: string;
}

/** 总装序列在 ownerByStepId 中的归属键（runner id 空间外的保留值） */
export const FINAL_OWNER = "final";

/** 一个部位的子装配序列：runner 元数据 + 归属它的步骤（保持原相对顺序） */
export interface RunnerSequence<S extends Step, R extends Runner> {
  runner: R;
  steps: S[];
}

/** 装配计划：部位子序列（runners 声明序）+ 总装序列 + 步骤归属索引 */
export interface AssemblyPlan<S extends Step, R extends Runner> {
  runnerSequences: RunnerSequence<S, R>[];
  /** 跨板件步骤（总装），恒排在有效序列最后；可能为空（lm02） */
  finalSteps: S[];
  /** stepId → runnerId | FINAL_OWNER（HUD 话术与步骤分组标题消费） */
  ownerByStepId: Record<string, string>;
}

/** 每部位进度（byPart 布局下抽屉/HUD 消费；linear 下为空数组） */
export interface RunnerProgress {
  /** runnerId 或 FINAL_OWNER */
  key: string;
  /** runner 名或「总装」 */
  name: string;
  done: number;
  count: number;
  isFinal: boolean;
}

/** 由步骤与零件归属推导装配计划（纯函数，消费方 useMemo 缓存） */
export function buildAssemblyPlan<S extends Step, R extends Runner>(
  steps: S[],
  runners: R[],
  partsById: Record<string, { runnerId: string }>
): AssemblyPlan<S, R> {
  const seqByRunner = new Map<string, S[]>();
  for (const r of runners) seqByRunner.set(r.id, []);
  const finalSteps: S[] = [];
  const ownerByStepId: Record<string, string> = {};

  for (const s of steps) {
    // 收集本步零件的 runner 归属（未知零件 id 过滤——坏数据防御）
    const owners = new Set(
      (s.partIds ?? [])
        .map((pid) => partsById[pid]?.runnerId)
        .filter((rid): rid is string => typeof rid === "string")
    );
    const rid = owners.size === 1 ? [...owners][0] : undefined;
    if (rid !== undefined && seqByRunner.has(rid)) {
      seqByRunner.get(rid)!.push(s);
      ownerByStepId[s.id] = rid;
    } else {
      // 跨 runner / partIds 为空 / 归属未知 runner → 保守归总装
      finalSteps.push(s);
      ownerByStepId[s.id] = FINAL_OWNER;
    }
  }

  // 过滤无步骤的空组（防御：抽屉不显示不可拼装的空部位行）
  const runnerSequences = runners
    .map((runner) => ({ runner, steps: seqByRunner.get(runner.id) ?? [] }))
    .filter((rs) => rs.steps.length > 0);

  return { runnerSequences, finalSteps, ownerByStepId };
}

/** byPart 默认排列：runners 声明序 + 总装恒最后（switchLayout 初始化用） */
export function defaultByPartOrder(plan: AssemblyPlan<Step, Runner>): string[] {
  return [
    ...plan.runnerSequences.flatMap((rs) => rs.steps.map((s) => s.id)),
    ...plan.finalSteps.map((s) => s.id),
  ];
}

/**
 * stepOrder 合法性：必须是 steps id 的全排列（等长、无重复、全部已知）。
 * 存档恢复与 orderedSteps 派生共用此判据——不合法一律静默回落 linear，
 * 与既有"未知 mode 回落 quick"先例同款（存档行容忍向前迁移）。
 */
export function isValidStepOrder(order: unknown, steps: { id: string }[]): order is string[] {
  if (!Array.isArray(order) || order.length !== steps.length) return false;
  const known = new Set(steps.map((s) => s.id));
  const seen = new Set<string>();
  for (const id of order) {
    if (typeof id !== "string" || !known.has(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}
