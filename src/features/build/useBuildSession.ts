/**
 * ============================================================
 * 装配会话 hook（拼装流程状态机 + 存档 + 完成奖励）
 * ============================================================
 * 为什么存在：
 *   Workbench.tsx 原本把「装配流程」（步进/播放/速度/模式/断点存档/
 *   完成写虚拟收藏）与五段 UI 渲染混在一个 613 行组件里。2026-10
 *   模块化重构将全部流程状态与副作用收拢到本 hook，主组件只保留
 *   组合与渲染（规范 §06 的四个子段落各自成组件）。
 *
 * 职责边界（不管什么）：
 *   - 视口交互态（选中零件/水口开关/爆炸视图）归 workbenchStore
 *     （zustand）管——本 hook 仅在 resetProgress 时调 getState().reset()
 *     清空视口态（与原实现一致）；
 *   - 抽屉当前 tab（drawerTab）已内化进 WorkbenchDrawer；
 *   - 「更多」弹层开关（moreOpen）留在 Workbench 主文件；
 *   - selectedPart 派生依赖 zustand 视口态，留在消费方组件。
 *
 * M5-B 增量（按部位自由拼装，设计裁决 D2「orderedSteps 重排方案」）：
 *   不引入 per-runner 双进度——byPart 布局下维护一条"有效步骤序列"
 *   orderedSteps（已完成前缀 + 活跃部位 + 其余部位 + 总装恒最后），
 *   stepIndex 仍是单标量、全部派生改吃 orderedSteps；linear 下
 *   orderedSteps 与 steps 引用相等 = 旧路径零行为变化。布局形态与
 *   步骤排列随存档持久化（layout/stepOrder 可选字段，旧档回落 linear）。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { nextVersion, sessionKeys } from "@lemo/assembly/sessions";
import { refreshBuildSessions } from "@/lib/api/core/session";
import { sessionUserId } from "@/lib/pocketbase";
import { loadBuildSession, saveBuildSession, grantVirtualCollectible, currentOwnerId } from "@/lib/api";
import { buildConfig } from "@/lib/config";
import type { AssemblyStep, BuildModelDetail, Part, Runner } from "@/lib/types";
import { clamp, uid } from "@/lib/utils";
import {
  buildAssemblyPlan, defaultByPartOrder, isValidStepOrder, FINAL_OWNER,
  type RunnerProgress,
} from "./assemblyPlan";
import { useWorkbenchView } from "./workbenchStore";

/** 检测 WebGL 可用性：three r186 只支持 WebGL2，只有 WebGL1 的设备必须回退 2D 色块层。 */
function supportsWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!c.getContext("webgl2");
  } catch {
    return false;
  }
}

/**
 * 完成徽章（Demo 基础成就）的轻量结构。
 * 注意与 types.ts 的全局 Achievement 契约（含 desc 字段）区分：
 * 工作台徽章仅 id/name/icon 三项，保持原实现推断，不扩字段。
 */
export interface EarnedAchievement {
  id: string;
  name: string;
  icon: string;
}

/** useBuildSession 返回的流程 API：只读状态 + 派生数据 + 操作函数 */
export interface BuildSessionApi {
  /* ---- 数据（防御兜底后的空数组安全值） ---- */
  steps: AssemblyStep[];
  parts: Part[];
  runners: Runner[];
  total: number;
  /** 模型包不可用（§09.2 状态矩阵）：步骤或零件为空；消费方据此提前渲染 ErrorBox */
  unavailable: boolean;

  /* ---- 状态机 ---- */
  /** 已完成步骤数（装配快照由此派生） */
  stepIndex: number;
  /** 快速模式自动播放中 */
  playing: boolean;
  /** 播放速度档位 1×/2×/4× */
  speed: number;
  mode: "quick" | "free";
  completed: boolean;
  /** 「✓ 已保存」闪现（自动保存 effect 驱动） */
  savedFlash: boolean;
  /** 是否已写入虚拟收藏（幂等标记） */
  granted: boolean;
  /** WebGL 可用性：挂载后检测（避免 SSR/水合不一致），false 回退 2D 色块层 */
  webglOk: boolean;

  /* ---- 派生 ---- */
  /** 已安装零件 ID 集合：已完成步骤的零件 */
  installedIds: Set<string>;
  /** 幽灵预览零件 ID 集合：下一步要安装的零件 */
  ghostIds: Set<string>;
  /** 当前待执行步骤 */
  currentStep: AssemblyStep | undefined;
  partsById: Record<string, Part>;
  earnedAchievements: EarnedAchievement[];

  /* ---- M5-B：按部位自由拼装（linear 下均为默认值，旧消费方零感知） ---- */
  /** 布局形态：linear 线性顺序 / byPart 按部位（与 mode 正交） */
  layout: "linear" | "byPart";
  /** 有效步骤序列：stepIndex/时间轴/步骤面板的索引基准（linear 下 === steps） */
  orderedSteps: AssemblyStep[];
  /** stepId → runnerId | FINAL_OWNER（步骤分组标题与 HUD 部位话术消费） */
  ownerByStepId: Record<string, string>;
  /** 当前聚焦部位（待执行步骤的归属 runner）；总装段/完成态为 null。
   *  纯派生自 orderedSteps+stepIndex——排列已表达焦点，不设第二真相源 */
  activeRunnerId: string | null;
  /** 待执行步骤属总装段（byPart） */
  inFinal: boolean;
  /** 各部位进度（抽屉部位行 n/m；linear 下为空数组） */
  runnerProgress: RunnerProgress[];
  /** 全部部位已完成 = 总装解锁（byPart） */
  allPartsDone: boolean;

  /* ---- 操作 ---- */
  togglePlaying: () => void;
  goStep: (index: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  skipToEnd: () => void;
  cycleSpeed: () => void;
  switchMode: (next: "quick" | "free") => void;
  /** 布局切换（进度按已完成步骤数换算，toast 明示；先暂停播放） */
  switchLayout: (next: "linear" | "byPart") => void;
  /** 聚焦部位：把该部位未完成步骤整体移至待完成队首（总装恒留最后） */
  focusRunner: (runnerId: string) => void;
  resetProgress: () => void;
  grantCollectible: () => Promise<void>;
}

/**
 * 拼装会话：状态机 + 断点存档 + 自动播放 + 完成奖励，全部流程逻辑的唯一入口。
 * model 变化（切换型号）时断点恢复 effect 以 model.id 为依赖自动重跑。
 */
export default function useBuildSession(model: BuildModelDetail): BuildSessionApi {
  const toast = useToast();

  /* 防御：数据缺失时保底为空数组，避免解构崩溃 */
  const steps = useMemo(() => model?.steps ?? [], [model]);
  const parts = useMemo(() => model?.parts ?? [], [model]);
  const runners = useMemo(() => model?.runners ?? [], [model]);
  const total = steps.length;

  /* ---------- 核心状态机 ---------- */
  const [owner] = useState(sessionUserId);
  // 工作台按账号和型号重挂载。初始值和慢回包都走同一套归一化，包含主动清零的存档。
  const readSnapshot = () => {
    const saved = loadBuildSession(model.id);
    const order = saved?.layout === "byPart" && isValidStepOrder(saved.stepOrder, steps) ? saved.stepOrder : null;
    return {
      updatedAt: saved?.updatedAt,
      stepIndex: typeof saved?.stepIndex === "number" ? clamp(saved.stepIndex, 0, total) : 0,
      speed: saved && buildConfig.speeds.includes(saved.speed as 1) ? saved.speed : 1,
      mode: saved?.mode === "free" ? "free" as const : "quick" as const,
      layout: order ? "byPart" as const : "linear" as const,
      order,
    };
  };
  const [initial] = useState(readSnapshot);
  const snapshot = useRef(initial);
  const [stepIndex, setStepIndex] = useState(initial.stepIndex);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(initial.speed);
  const [mode, setMode] = useState(initial.mode);
  const [layout, setLayout] = useState(initial.layout);
  const [byPartOrder, setByPartOrder] = useState(initial.order);
  const [savedFlash, setSavedFlash] = useState(false);
  const [granted, setGranted] = useState(false);

  /* WebGL 可用性：挂载后检测（避免 SSR/水合不一致），不支持则回退 2D 色块层 */
  const [webglOk, setWebglOk] = useState(false);
  useEffect(() => {
    setWebglOk(supportsWebGL());
  }, []);

  const completed = total > 0 && stepIndex >= total;

  /* 模型包不可用（§09.2 状态矩阵）：布尔上抛，ErrorBox 渲染留在 Workbench */
  const unavailable = total === 0 || parts.length === 0;

  /* ---------- 索引与装配计划（M5-B 派生的公共输入） ---------- */
  const partsById = useMemo(() => {
    const map: Record<string, Part> = {};
    for (const p of parts) map[p.id] = p;
    return map;
  }, [parts]);
  const stepsById = useMemo(() => {
    const map: Record<string, AssemblyStep> = {};
    for (const s of steps) map[s.id] = s;
    return map;
  }, [steps]);
  /** 装配计划：部位子序列 + 总装序列纯推导（assemblyPlan.ts 头注有实证） */
  const plan = useMemo(
    () => buildAssemblyPlan(steps, runners, partsById),
    [steps, runners, partsById]
  );

  /* ---------- 有效步骤序列（M5-B 设计 D2：重排方案核心） ----------
     linear 下与 steps 引用相等 → installedIds/时间轴/步骤面板等全部旧
     派生与旧 UI 零变化；byPart 下按 byPartOrder 排列映射，非法排列
     （长度/重复/未知 id）静默回落 steps（坏数据防御） */
  const orderedSteps = useMemo(() => {
    if (layout !== "byPart" || !isValidStepOrder(byPartOrder, steps)) return steps;
    return byPartOrder.map((id) => stepsById[id]);
  }, [layout, byPartOrder, steps, stepsById]);

  /* ---------- 断点恢复：本机初始化后仍接收当前账号的云端变化 ---------- */
  useEffect(() => {
    function notify(index: number) {
      toast.show(index >= total && total > 0 ? "已恢复存档：上次已完成拼装"
        : `已恢复存档：第 ${Math.min(index + 1, total)} 步`, "info");
    }
    function restore() {
      if (owner !== sessionUserId()) return;
      const next = readSnapshot();
      if (!next.updatedAt || next.updatedAt === snapshot.current.updatedAt) return;
      snapshot.current = next;
      setPlaying(false);
      setStepIndex(next.stepIndex);
      setSpeed(next.speed);
      setMode(next.mode);
      setLayout(next.layout);
      setByPartOrder(next.order);
      setGranted(false);
      notify(next.stepIndex);
    }
    if (initial.stepIndex > 0) notify(initial.stepIndex);
    const file = sessionKeys(owner, buildConfig).file(model.id);
    function onStorage(event: StorageEvent) {
      if (event.key === file) restore();
    }
    window.addEventListener("lemo:build-sessions", restore);
    window.addEventListener("storage", onStorage);
    refreshBuildSessions();
    return () => {
      window.removeEventListener("lemo:build-sessions", restore);
      window.removeEventListener("storage", onStorage);
    };
    // 工作台以账号和型号为 key，快照函数只使用这次挂载的模型。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, model.id]);

  /* 自动保存只响应编辑。恢复完成后即使 effect 再运行，也不能用当前时间重写旧档。 */
  useEffect(() => {
    if (owner !== sessionUserId() || total === 0) return;
    const prev = snapshot.current;
    if (stepIndex === prev.stepIndex && speed === prev.speed && mode === prev.mode &&
        layout === prev.layout && byPartOrder === prev.order) return;
    const updatedAt = nextVersion({ modelId: model.id, updatedAt: prev.updatedAt });
    snapshot.current = { stepIndex, speed, mode, layout, order: byPartOrder, updatedAt };
    saveBuildSession({
      modelId: model.id,
      stepIndex,
      speed,
      mode,
      /* M5-B：布局随档持久化；linear 不写 stepOrder（保持旧档形状，
         也让"回落 linear"路径始终等价于从未用过 byPart 的旧客户端） */
      layout,
      stepOrder: layout === "byPart" ? byPartOrder ?? undefined : undefined,
      completedAt: completed ? new Date().toISOString() : undefined,
      updatedAt,
    }, owner);
    setSavedFlash(true);
    const timer = setTimeout(() => setSavedFlash(false), 1200);
    return () => clearTimeout(timer);
  }, [owner, stepIndex, speed, mode, model.id, total, completed, layout, byPartOrder]);

  /* ---------- 快速模式自动播放：按速度档位步进 ----------
     Math.max(400,…) 为防御性下限：当前最快档 2600/4=650ms 不会触及，
     防未来更高倍速使步进间隔短于一帧导致播放失控。
     M5-B：自动播放沿 orderedSteps 推进，跨部位天然支持（重排只动待完成
     区，播放逻辑零改动）；跨入总装段的提示由下方独立 effect 承担 */
  useEffect(() => {
    if (!playing || mode !== "quick" || completed) return;
    const interval = Math.max(400, buildConfig.baseStepIntervalMs / speed);
    const timer = setTimeout(() => setStepIndex((i) => Math.min(i + 1, total)), interval);
    return () => clearTimeout(timer);
  }, [playing, mode, speed, stepIndex, completed, total]);

  /* ---------- 装配快照派生：已完成步骤的零件=已安装 ----------
     M5-B：数据源 steps → orderedSteps（linear 下两者引用相等，行为不变；
     byPart 下"前缀闭包"语义沿有效序列成立——重排只动待完成区） */
  const installedIds = useMemo(() => {
    const set = new Set<string>();
    for (const step of orderedSteps.slice(0, stepIndex)) {
      for (const pid of step.partIds ?? []) set.add(pid);
    }
    return set;
  }, [orderedSteps, stepIndex]);

  /** 当前待执行步骤（下一步要安装的零件以"幽灵"态预览） */
  const currentStep = orderedSteps[clamp(stepIndex, 0, Math.max(total - 1, 0))];
  const ghostIds = useMemo(
    () => new Set(stepIndex < total ? (currentStep?.partIds ?? []) : []),
    [stepIndex, total, currentStep]
  );

  /* ---------- M5-B 部位上下文派生（抽屉/HUD/总装解锁条件消费） ---------- */
  /** 待执行步骤的归属：runnerId | FINAL_OWNER | null（完成态） */
  const currentOwner =
    layout === "byPart" && stepIndex < total
      ? plan.ownerByStepId[currentStep?.id ?? ""] ?? null
      : null;
  const activeRunnerId = currentOwner !== null && currentOwner !== FINAL_OWNER ? currentOwner : null;
  const inFinal = currentOwner === FINAL_OWNER;
  /** 全部部位完成 = 总装解锁（总装序列为空时恒 true，不阻塞 completed） */
  const allPartsDone =
    layout === "byPart" &&
    plan.runnerSequences.every((rs) =>
      rs.steps.every((s) => orderedSteps.indexOf(s) < stepIndex)
    );

  /* ---------- M5-B：跨入总装段提示（byPart 专属，一次性） ----------
     用 ref 记录上一步归属而非在 setStepIndex updater 内判断——updater 必须
     是纯函数（StrictMode 双调用会重复 toast）；焦点切换/时间轴跳跃进入
     总装段同样触发（语义 = "接下来开始总装"，与推进方式无关） */
  const prevOwnerRef = useRef<string | null>(null);
  useEffect(() => {
    if (layout !== "byPart") {
      prevOwnerRef.current = null;
      return;
    }
    const prev = prevOwnerRef.current;
    prevOwnerRef.current = currentOwner;
    if (prev !== null && prev !== FINAL_OWNER && currentOwner === FINAL_OWNER) {
      toast.show("全部部位完成，进入总组装阶段", "info");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, currentOwner]);

  /** 各部位进度：done = 位于 stepIndex 之前的该部位步骤数。
   *  用计数而非"连续区间"公式——从 linear 切换来的前缀区可混排多部位
   *  步骤，区间起点不唯一；计数派生在任意排列下都成立（O(n²) 但 n≤20） */
  const runnerProgress = useMemo<RunnerProgress[]>(() => {
    if (layout !== "byPart") return [];
    const rows: RunnerProgress[] = plan.runnerSequences.map((rs) => ({
      key: rs.runner.id,
      name: rs.runner.name,
      isFinal: false,
      count: rs.steps.length,
      done: rs.steps.filter((s) => orderedSteps.indexOf(s) < stepIndex).length,
    }));
    // 总装行仅在存在总装步骤时出现（lm02 无总装，不显示锁定行）
    if (plan.finalSteps.length > 0) {
      rows.push({
        key: FINAL_OWNER,
        name: "总装",
        isFinal: true,
        count: plan.finalSteps.length,
        done: plan.finalSteps.filter((s) => orderedSteps.indexOf(s) < stepIndex).length,
      });
    }
    return rows;
  }, [layout, plan, orderedSteps, stepIndex]);

  /* ---------- 操作 ---------- */
  const goStep = (index: number) => {
    // 状态跳转：装配状态完全由 stepIndex 派生，天然可重现（§06.4）
    setStepIndex(clamp(index, 0, total));
    setPlaying(false);
  };
  const nextStep = () => {
    // 幂等：completed 后不再推进（clamp 上限 total，装配快照不越界）
    if (completed) return;
    setStepIndex((i) => Math.min(i + 1, total));
  };
  const prevStep = () => {
    // 回退先暂停自动播放，避免"边播边退"的状态竞争
    setPlaying(false);
    setStepIndex((i) => Math.max(0, i - 1));
  };
  const skipToEnd = () => {
    // 跳过必须更新实际装配状态，不只是播放速度（§06.2）
    setPlaying(false);
    setStepIndex(total);
    toast.show("已跳至结尾：装配状态同步更新", "info");
  };
  const cycleSpeed = () => {
    // 速度档位循环切换：1×→2×→4×→1×（档位表来自 config.buildConfig.speeds）
    const list = buildConfig.speeds;
    const next = list[(list.indexOf(speed as 1) + 1) % list.length] ?? 1;
    setSpeed(next);
  };
  const switchMode = (next: "quick" | "free") => {
    if (next === mode) return;
    setMode(next);
    setPlaying(false); // 切换模式先暂停，避免状态竞争
    toast.show(next === "quick" ? "已切回快速模式（自动流程）" : "已进入自由模式：手动安装零件", "info");
  };

  /* ---------- M5-B：布局切换（设计 D3——进度双向换算，有损但无卡死） ---------- */
  const switchLayout = (next: "linear" | "byPart") => {
    if (next === layout) return;
    setPlaying(false); // 切换先暂停，避免重排瞬间自动播放跨越部位
    if (next === "byPart") {
      // linear→byPart：已完成前缀步骤按默认序（runners 声明序+总装最后）
      // 排至队首，stepIndex 数值不变 → 已装零件集合无损保留；
      // 有损的只是待完成序列的次序（这正是用户想要的重排自由）
      const covered = new Set(steps.slice(0, stepIndex).map((s) => s.id));
      const def = defaultByPartOrder(plan);
      setByPartOrder([
        ...def.filter((id) => covered.has(id)),
        ...def.filter((id) => !covered.has(id)),
      ]);
      setLayout("byPart");
      toast.show("已切换为按部位拼装：进度按已完成步骤数换算", "info");
    } else {
      // byPart→linear：stepIndex 数值保留但语义变为线性前缀——若按部位
      // 完成的集合不是线性前缀，零件摆放会重排（有损换算，toast 明示）
      setLayout("linear");
      setByPartOrder(null);
      toast.show(
        completed
          ? "已切回线性拼装：拼装已全部完成"
          : `已切回线性拼装：进度按已完成步骤数换算至第 ${Math.min(stepIndex + 1, total)} 步`,
        "info"
      );
    }
  };

  /* ---------- M5-B：聚焦部位（「先拼此部位」） ----------
     把该部位未完成步骤移到待完成队首（stepIndex 之后）：
     - 前缀区（已完成）不动——"已装集合 = 有效序列前缀闭包"不可破坏；
     - 其余待完成步骤保持相对顺序 → 总装段自然留在队尾（恒锁定最后）；
     - 已在队首（活跃部位）no-op 只提示，不产生无意义重排 */
  const focusRunner = (runnerId: string) => {
    if (layout !== "byPart" || completed) return;
    const seq = plan.runnerSequences.find((rs) => rs.runner.id === runnerId);
    // 总装/未知 id 不可聚焦：总装恒在队尾，全部部位完成后自动成为当前段
    if (!seq) return;
    const ids = new Set(seq.steps.map((s) => s.id));
    const pending = orderedSteps.slice(stepIndex);
    const focused = pending.filter((s) => ids.has(s.id));
    if (focused.length === 0) {
      toast.show(`部位「${seq.runner.name}」已拼装完成`, "info");
      return;
    }
    if (focused[0].id === pending[0]?.id) {
      toast.show(`正在拼装部位「${seq.runner.name}」`, "info");
      return;
    }
    const rest = pending.filter((s) => !ids.has(s.id));
    setByPartOrder([
      ...orderedSteps.slice(0, stepIndex),
      ...focused,
      ...rest,
    ].map((s) => s.id));
    toast.show(`已切换至部位「${seq.runner.name}」：剩余 ${focused.length} 步`, "info");
  };

  const resetProgress = async () => {
    // 重要操作需确认（规范 §04.2 全局交互约束）
    if (!await confirmAction("重置进度", "确定重置拼装进度吗？当前进度存档将被清空。")) return;
    setPlaying(false);
    setStepIndex(0);
    setLayout("linear");    // M5-B：布局回线性默认（排列随档清空）
    setByPartOrder(null);
    useWorkbenchView.getState().reset(); // 清空选中/悬停/爆炸视图
    setGranted(false);
    toast.show("进度已重置", "info");
  };

  /* ---------- 完成徽章（Demo 基础成就） ---------- */
  const earnedAchievements = useMemo<EarnedAchievement[]>(() => {
    if (!completed) return [];
    const list = [{ id: "ach1", name: "初次预拼装", icon: "🥇" }];
    if (speed === 4) list.push({ id: "ach2", name: "速度组装手", icon: "⚡" });
    if (mode === "free") list.push({ id: "ach3", name: "自由模式大师", icon: "🛠️" });
    // M5-B：按部位布局下完成拼装（设计 D6；本地轻量接口，零契约风险）
    if (layout === "byPart") list.push({ id: "ach4", name: "部位组装大师", icon: "🧩" });
    return list;
  }, [completed, speed, mode, layout]);

  /* ---------- 完成 → 生成虚拟收藏记录（不伪装实体库存） ----------
     M2：grantVirtualCollectible 为异步（本地写入 + PocketBase 写穿）。
     幂等语义：granted 已置位则仅提示不重复写；失败时 toast 携带重试回调 */
  const grantCollectible = async () => {
    if (owner !== sessionUserId()) return;
    if (granted) {
      toast.show("已收入展柜虚拟分区，无需重复添加", "info");
      return;
    }
    const ok = await grantVirtualCollectible({
      id: uid("vc"),
      ownerId: currentOwnerId(), // 当前会话身份（mock 模式回落演示 u1）
      modelName: model.name,
      modelId: model.id,
      mode,
      completedAt: new Date().toISOString(),
      cover: model.cover,
      achievementIds: earnedAchievements.map((a) => a.id),
    });
    if (owner !== sessionUserId()) return;
    if (ok) {
      setGranted(true);
      toast.show("已加入数字展柜 · 虚拟收藏分区 ✦");
    } else {
      toast.show("写入收藏失败（服务器与本地均未成功），请检查网络或浏览器存储设置", "error", () => void grantCollectible());
    }
  };

  return {
    steps, parts, runners, total, unavailable,
    stepIndex, playing, speed, mode, completed,
    savedFlash, granted, webglOk,
    installedIds, ghostIds, currentStep, partsById,
    earnedAchievements,
    /* M5-B：按部位自由拼装（linear 默认值下旧消费方零感知） */
    layout, orderedSteps, ownerByStepId: plan.ownerByStepId,
    activeRunnerId, inFinal, runnerProgress, allPartsDone,
    switchLayout, focusRunner,
    togglePlaying: () => setPlaying((p) => !p),
    goStep, nextStep, prevStep, skipToEnd,
    cycleSpeed, switchMode, resetProgress, grantCollectible,
  };
}
