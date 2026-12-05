"use client";

/**
 * ============================================================
 * 底部抽屉（规范 §06.2）：板件清单 / 当前步骤 / 工具 / 结构视图
 * 折叠收口（2026-10-24）：四面板点标签才展开（再点收起）；移动端默认
 *   全收起（抽屉只剩一行标签），桌面右侧分栏默认展开。
 * ============================================================
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 为什么四面板放同一文件：各面板 JSX 均 <45 行且只被本抽屉消费，
 *   拆成独立文件属过度碎片化；以内部函数组件分节即可。
 * 内化的状态与订阅：
 *   - drawerTab（当前面板）为纯抽屉内 UI 态，拆分后不再进主状态机；
 *   - 视口交互态（选中零件/水口/爆炸视图）直接订阅 workbenchStore
 *     （zustand），不经 props 钻取——与 Canvas 场景跨层共享同一 store。
 * M5-B 增量（按部位自由拼装）：
 *   - 板件清单面板 = 部位 UI 宿主（本就是按 runner 分组的天然骨架）：
 *     顶部布局开关 + 每部位进度/「先拼此部位」+ 总装锁定行；
 *   - 步骤面板吃"有效步骤序列"（linear 下与全局序列引用相等，DOM 零
 *     变化），byPart 下按部位边界插分组小标题；
 *   - 全部新元素用全新 aria 锚点，不触碰 verify-3d 既有断言。
 */
import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { IconBurst, IconLock, IconPuzzle, IconStepBack, IconTrash } from "@/components/ui/Icons";
import type { AssemblyStep, Part, Runner } from "@/lib/types";
import { cn } from "@/lib/utils";
import { drawerDragPreview, drawerHeightCss, isDrawerOpen, resolveDrawerDrag, type DrawerLevel } from "./drawerGesture";
import styles30 from "./workbench30.module.css";
import { FINAL_OWNER, type RunnerProgress } from "./assemblyPlan";
import { usePartColors } from "./partColors";
import { useWorkbenchView } from "./workbenchStore";
import styles from "./workbench.module.css";

/** 抽屉标签定义 */
const DRAWER_TABS = [
  { key: "runners", label: "板件" },
  { key: "steps", label: "步骤" },
  { key: "tools", label: "工具" },
  { key: "structure", label: "结构" },
] as const;
type DrawerTab = (typeof DRAWER_TABS)[number]["key"];

/* ---------- 面板一：板件清单（板件 → 零件，点击定位选中，视窗同步高亮） ---------- */

/** 板件清单：按板件（runner）分组罗列零件；点击行 = 切换选中，
 *  视窗经 workbenchStore 同步高亮同一零件（跨 Canvas 共享，无需回传）。
 *  行尾三态徽标读装配快照：已装 / 待装（本步幽灵件）/ —（未轮到）。
 *  M5-B：兼作"按部位拼装"控制面板——布局开关 + 部位进度/聚焦按钮 +
 *  总装锁定行（linear 下三块新 UI 均不渲染或为关闭态，旧 DOM 不变）。 */
function RunnersPanel({
  runners,
  partsById,
  installedIds,
  ghostIds,
  selectedPartId,
  toggleSelect,
  layout,
  runnerProgress,
  activeRunnerId,
  allPartsDone,
  inFinal,
  onSwitchLayout,
  onFocusRunner,
}: {
  runners: Runner[];
  partsById: Record<string, Part>;
  installedIds: Set<string>;
  ghostIds: Set<string>;
  selectedPartId: string | null;
  toggleSelect: (id: string) => void;
  layout: "linear" | "byPart";
  runnerProgress: RunnerProgress[];
  activeRunnerId: string | null;
  allPartsDone: boolean;
  inFinal: boolean;
  onSwitchLayout: (next: "linear" | "byPart") => void;
  onFocusRunner: (runnerId: string) => void;
}) {
  /* 总装行数据（无总装步骤的型号为 undefined，行整体不渲染——lm02 形态） */
  const finalProg = runnerProgress.find((p) => p.isFinal);
  return (
    <div className="lm-col" style={{ gap: 10 }}>
      {/* ---- M5-B：按部位拼装布局开关（全新 aria 锚点「按部位拼装」） ---- */}
      <button
        type="button"
        className={cn(styles.ctlChip, layout === "byPart" && styles.ctlChipActive)}
        aria-pressed={layout === "byPart"}
        aria-label="按部位拼装"
        onClick={() => onSwitchLayout(layout === "byPart" ? "linear" : "byPart")}
        title="开启后可任选部位先拼，全部部位完成后最后总装"
      >
        <IconPuzzle size={14} strokeWidth={2} />
        按部位拼装 {layout === "byPart" ? "开" : "关"}
      </button>
      {layout === "byPart" ? (
        <p className="lm-meta" style={{ margin: "-4px 0 0" }}>
          任选部位先拼，进度按已完成步骤数换算；全部部位完成后进入总装
        </p>
      ) : null}
      {runners.map((r) => {
        /* 部位进度行（byPart 专属）：n/m 步 + 聚焦按钮/状态徽标 */
        const prog = layout === "byPart" ? runnerProgress.find((p) => p.key === r.id) : undefined;
        return (
        <section key={r.id}>
          <div className="lm-field__label" style={{ marginBottom: 4 }}>
            {r.name}
            {prog ? (
              <span className="lm-row" style={{ gap: 6, marginLeft: 8, verticalAlign: "middle" }}>
                <span className="lm-meta">{prog.done}/{prog.count} 步</span>
                {prog.done >= prog.count ? (
                  <span className="lm-badge lm-badge--success">✓ 完成</span>
                ) : activeRunnerId === r.id ? (
                  <span className="lm-badge lm-badge--success">拼装中</span>
                ) : (
                  <button
                    type="button"
                    className="lm-badge lm-badge--neutral"
                    style={{ cursor: "pointer", border: "none", font: "inherit" }}
                    aria-label={`先拼此部位 ${r.name}`}
                    onClick={() => onFocusRunner(r.id)}
                  >
                    先拼此部位
                  </button>
                )}
              </span>
            ) : null}
          </div>
          {(r.partIds ?? []).map((pid) => {
            const p = partsById[pid];
            if (!p) return null; // 坏数据防御
            return (
              <button
                key={pid}
                type="button"
                className={cn(styles.rowItem, selectedPartId === pid && styles.rowItemActive)}
                onClick={() => toggleSelect(pid)}
              >
                <span className="lm-badge lm-badge--neutral">{p.code}</span>
                <span className="lm-ellipsis-1" style={{ flex: 1 }}>{p.name}</span>
                {/* 装配状态三态：已装=快照在册；待装=本步将出现的幽灵件（警示色）；—=未轮到 */}
                {installedIds.has(pid) ? (
                  <span className="lm-meta">已装</span>
                ) : ghostIds.has(pid) ? (
                  <span className="lm-meta" style={{ color: "var(--lemo-warning)" }}>待装</span>
                ) : (
                  <span className="lm-meta">—</span>
                )}
                <span className="lm-meta">水口×{p.gates?.length ?? 0}</span>
              </button>
            );
          })}
        </section>
        );
      })}
      {/* ---- M5-B：总装段（恒锁定最后；全部部位完成后解锁，无总装步骤
            的型号不渲染此行——lm02 形态） ---- */}
      {layout === "byPart" && finalProg ? (
        <section>
          <div className="lm-field__label" style={{ marginBottom: 4 }}>
            总装 · 各部位合体
            <span className="lm-row" style={{ gap: 6, marginLeft: 8, verticalAlign: "middle" }}>
              <span className="lm-meta">{finalProg.done}/{finalProg.count} 步</span>
              {finalProg.done >= finalProg.count ? (
                <span className="lm-badge lm-badge--success">✓ 完成</span>
              ) : allPartsDone ? (
                <span className="lm-badge lm-badge--success">{inFinal ? "拼装中" : "已解锁"}</span>
              ) : (
                <span className="lm-meta" style={{ color: "var(--lemo-warning)" }}>
                  <IconLock size={12} strokeWidth={2} />
                  需全部部位完成后进行
                </span>
              )}
            </span>
          </div>
          <p className="lm-meta" style={{ margin: 0 }}>
            跨板件步骤：组合为整机
          </p>
        </section>
      ) : null}
    </div>
  );
}

/* ---------- 面板二：步骤列表（点击跳转，装配快照可重现 §06.4） ---------- */

/** 步骤列表：点击任意步骤跳转（装配状态按快照重现，非线性锁定）；
 *  done = 已过步骤（✓ 徽标），current = 当前步且未完成（高亮 + aria-current）。
 *  M5-B：steps 吃"有效步骤序列"（byPart 下为重排后的 orderedSteps，序号
 *  徽标仍显示步骤原始 index——数据编号是零件说明书语言，不随重排变化）；
 *  groupOf 提供部位分组标签，相邻步骤组不同时插小标题（linear 不传，
 *  DOM 与原实现逐字节一致）。 */
function StepsPanel({
  steps,
  stepIndex,
  completed,
  onGoStep,
  groupOf,
}: {
  steps: AssemblyStep[];
  stepIndex: number;
  completed: boolean;
  onGoStep: (index: number) => void;
  groupOf?: (s: AssemblyStep) => string;
}) {
  return (
    <div className="lm-col" style={{ gap: 2 }}>
      {steps.map((s, i) => {
        /* 完成后（completed）不再有"当前步"高亮，全部步骤归入已完成态 */
        const done = i < stepIndex;
        const current = i === stepIndex && !completed;
        /* 分组小标题：本步组标签与前一步不同即渲染（首步恒渲染） */
        const group = groupOf?.(s);
        const showGroupHeader =
          !!group && group !== (i > 0 ? groupOf?.(steps[i - 1]) : undefined);
        return (
          <Fragment key={s.id}>
            {showGroupHeader ? (
              <div className="lm-field__label" style={{ marginTop: i === 0 ? 0 : 8, marginBottom: 2 }}>
                {group}
              </div>
            ) : null}
            <button
              type="button"
              className={cn(styles.rowItem, current && styles.rowItemActive)}
              onClick={() => onGoStep(i)}
              aria-current={current ? "step" : undefined}
            >
              <span className="lm-badge" style={{ background: done ? "#e6f2ec" : "var(--lemo-surface-soft)", color: done ? "var(--lemo-success)" : "var(--lemo-text-secondary)" }}>
                {done ? "✓" : s.index}
              </span>
              <span className="lm-col" style={{ flex: 1, gap: 0 }}>
                <span className="lm-ellipsis-1">
                  {s.title}
                  {s.isKey ? <span className="lm-meta"> · 关键步骤</span> : null}
                </span>
                {s.hint ? <span className="lm-meta lm-ellipsis-1">{s.hint}</span> : null}
              </span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

/* ---------- 面板三：工具（视图开关与进度管理） ---------- */

/** 工具面板：两个视图开关（水口标记 / 爆炸视图）均带 aria-pressed 供读屏；
 *  「回到起点」= 跳第 0 步（不清进度），「重置进度」为破坏性操作（主文件弹确认）。 */
function ToolsPanel({
  showGates,
  toggleGates,
  explode,
  toggleExplode,
  onBackToStart,
  onResetProgress,
}: {
  showGates: boolean;
  toggleGates: () => void;
  explode: boolean;
  toggleExplode: () => void;
  onBackToStart: () => void;
  onResetProgress: () => void;
}) {
  const colorById = usePartColors((s) => s.colorById);
  const schemes = usePartColors((s) => s.schemes);
  const clearAll = usePartColors((s) => s.clearAll);
  const saveScheme = usePartColors((s) => s.saveScheme);
  const applyScheme = usePartColors((s) => s.applyScheme);
  const deleteScheme = usePartColors((s) => s.deleteScheme);
  const [schemeName, setSchemeName] = useState("");
  const painted = Object.keys(colorById).length;
  return (
    <div className="lm-col" style={{ gap: 8 }}>
      <button type="button" className={styles.rowItem} onClick={toggleGates} aria-pressed={showGates}>
        <span>●</span> 水口标记 <span className="lm-meta">{showGates ? "开" : "关"}</span>
      </button>
      <button type="button" className={styles.rowItem} onClick={toggleExplode} aria-pressed={explode}>
        <span style={{ display: "inline-flex", verticalAlign: "-3px" }}>
          <IconBurst size={15} strokeWidth={1.8} />
        </span>{" "}
        爆炸视图 <span className="lm-meta">{explode ? "开" : "关"}</span>
      </button>
      {/* ---- 配色（2026-11-15 王睿令）：整模型一键恢复原色 + 命名改色方案存/套/删 ---- */}
      <div className="lm-field__label" style={{ marginTop: 4 }}>配色</div>
      <button
        type="button"
        className={styles.rowItem}
        style={{ opacity: painted === 0 ? 0.5 : 1 }}
        disabled={painted === 0}
        onClick={clearAll}
      >
        一键恢复原色 <span className="lm-meta">{painted === 0 ? "当前无改色" : `清 ${painted} 件`}</span>
      </button>
      <div className="lm-row" style={{ gap: 6 }}>
        <input
          className="lm-input"
          style={{ flex: 1, height: 36, minHeight: 36 }}
          placeholder="方案名（选填）"
          value={schemeName}
          maxLength={20}
          aria-label="改色方案名"
          onChange={(e) => setSchemeName(e.target.value)}
        />
        <button
          type="button"
          className={styles.ctlChip}
          style={{ opacity: painted === 0 ? 0.5 : 1 }}
          disabled={painted === 0}
          onClick={() => {
            if (saveScheme(schemeName)) setSchemeName("");
          }}
        >
          保存当前方案
        </button>
      </div>
      {schemes.length === 0 ? (
        <p className="lm-meta" style={{ margin: 0 }}>还没有保存的改色方案；先改色再「保存当前方案」。</p>
      ) : (
        schemes.map((s) => (
          <div key={s.id} className={styles.rowItem} style={{ cursor: "default" }}>
            <span className="lm-ellipsis-1" style={{ flex: 1 }}>{s.name}</span>
            <span className="lm-meta">{Object.keys(s.colors).length} 件</span>
            <button type="button" className={styles.ctlChip} onClick={() => applyScheme(s.id)}>套用</button>
            <button
              type="button"
              className={styles.ctlChip}
              style={{ color: "var(--lemo-danger)" }}
              onClick={() => deleteScheme(s.id)}
            >
              删除
            </button>
          </div>
        ))
      )}
      <button type="button" className={styles.rowItem} onClick={onBackToStart}>
        <IconStepBack size={14} strokeWidth={2} /> 回到起点
      </button>
      {/* 危险色 + 垃圾桶图标：重置会清空全部装配进度，视觉强度须与破坏性匹配 */}
      <button type="button" className={styles.rowItem} style={{ color: "var(--lemo-danger)" }} onClick={onResetProgress}>
        <IconTrash size={16} /> 重置进度（需确认）
      </button>
      {/* 面板尾注：向用户说明 3D 视窗的能力边界与资产替换路径（演示期文案） */}
      <p className="lm-meta" style={{ padding: "4px 8px" }}>
        拖动旋转、缩放查看；WebGL 不可用时回退 2D 色块。
      </p>
    </div>
  );
}

/* ---------- 面板四：结构视图（装配先后关系，层级列表简化版） ---------- */

/** 结构视图：把步骤序列压成"先后关系总览"（每步一行 + 零件编号串）；
 *  未到的步骤降透明度（0.55）表达"尚未装配"，不隐藏——保持全局结构可见。 */
function StructurePanel({
  modelName,
  steps,
  partsById,
  stepIndex,
}: {
  modelName: string;
  steps: AssemblyStep[];
  partsById: Record<string, Part>;
  stepIndex: number;
}) {
  return (
    <div className="lm-col" style={{ gap: 6 }}>
      <div className="lm-field__label">{modelName} · 装配结构</div>
      {steps.map((s, i) => (
        <div key={s.id} className="lm-row" style={{ gap: 8, fontSize: 13, opacity: i < stepIndex ? 1 : 0.55 }}>
          <span className="lm-meta" style={{ width: 22, flex: "none" }}>{s.index}.</span>
          <span className="lm-ellipsis-1">{s.title}</span>
          <span className="lm-meta" style={{ flex: "none" }}>
            {(s.partIds ?? []).map((pid) => partsById[pid]?.code ?? "?").join(" + ")}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------- 抽屉主体 ---------- */
interface WorkbenchDrawerProps {
  modelName: string;
  runners: Runner[];
  /** 有效步骤序列（M5-B：byPart 下为重排序列；linear 下 === 全局 steps） */
  steps: AssemblyStep[];
  partsById: Record<string, Part>;
  stepIndex: number;
  completed: boolean;
  installedIds: Set<string>;
  ghostIds: Set<string>;
  onGoStep: (index: number) => void;
  onResetProgress: () => void;
  /* ---- M5-B：按部位自由拼装（linear 下均为默认值，面板 UI 不渲染新块） ---- */
  layout: "linear" | "byPart";
  ownerByStepId: Record<string, string>;
  runnerProgress: RunnerProgress[];
  activeRunnerId: string | null;
  allPartsDone: boolean;
  inFinal: boolean;
  onSwitchLayout: (next: "linear" | "byPart") => void;
  onFocusRunner: (runnerId: string) => void;
}

export default function WorkbenchDrawer({
  modelName,
  runners,
  steps,
  partsById,
  stepIndex,
  completed,
  installedIds,
  ghostIds,
  onGoStep,
  onResetProgress,
  layout,
  ownerByStepId,
  runnerProgress,
  activeRunnerId,
  allPartsDone,
  inFinal,
  onSwitchLayout,
  onFocusRunner,
}: WorkbenchDrawerProps) {
  /* 当前面板：纯抽屉内 UI 态（拆分后内化，不进主状态机/存档）；
   * 默认 "steps"——作业中最高频查看的是当前步骤指引 */
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("steps");

  /* 折叠态（移动端空间收口）：点标签才展开对应面板，再点已展开的标签收起；
   * 移动端默认全收起（抽屉只剩一行标签），桌面端（≥1200px 右侧分栏）默认展开。
   * 2026-12-05 用户令：底部把手可拖动——上拉逐级占满全屏、下拉回到底边栏状态。
   * 三档（collapsed / open / full）与落档判定在 drawerGesture.ts（带单测）。 */
  const [level, setLevel] = useState<DrawerLevel>("collapsed");
  useEffect(() => {
    if (window.matchMedia("(min-width: 1200px)").matches) setLevel("open");
  }, []);
  const open = isDrawerOpen(level);
  const activateTab = (key: DrawerTab) => {
    if (key === drawerTab) {
      /* 点已选中的标签：展开↔收起；已占满时先退回默认展开高度（避免一次误触直接收起） */
      setLevel((current) => (current === "full" ? "open" : current === "open" ? "collapsed" : "open"));
    } else {
      setDrawerTab(key);
      setLevel((current) => (current === "full" ? "full" : "open"));
    }
  };

  /* ---- 把手拖拽：只做指针事件与预览位移，落档交给纯函数 ----
     2026-12-05 两个稳健性要求（实况截图踩过）：预览位移夹在 ±小范围（抽屉不会飞走）、
     松手判定挂在 window 上（指针在把手外松开/被浏览器取消也必须落档并复位）。 */
  const [dragDy, setDragDy] = useState(0);
  const dragRef = useRef<{ startY: number; level: DrawerLevel; pointerId: number } | null>(null);
  const onGripPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    /* 只认主指针（触屏/鼠标左键）；避免多指缩放时插一脚 */
    if (!event.isPrimary || event.button > 0) return;
    dragRef.current = { startY: event.clientY, level, pointerId: event.pointerId };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 部分浏览器对合成事件不支持捕获，下面 window 监听兜底 */
    }
    setDragDy(0);
  };
  const onGripPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    setDragDy(drawerDragPreview(event.clientY - drag.startY));
  };
  const finishGripDrag = (clientY: number | null) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (clientY !== null) {
      setLevel(resolveDrawerDrag(drag.level, clientY - drag.startY));
    }
    /* 无坐标（pointercancel / 窗口失焦）：不换档，只复位预览 */
    setDragDy(0);
  };
  /* 松手/取消一律在 window 收口：把手被手指盖住时 pointerup 仍会冒泡到 window */
  useEffect(() => {
    const onUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      finishGripDrag(event.clientY);
    };
    const onCancel = () => finishGripDrag(null);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onCancel);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onCancel);
    };
    // finishGripDrag 只读 ref，不随渲染变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* 换档/切面板后复位预览，避免残留位移让抽屉错位 */
  useEffect(() => {
    setDragDy(0);
  }, [level, drawerTab]);

  /* M5-B：步骤面板分组标签（仅 byPart 传入；linear 下 undefined →
   * StepsPanel 不渲染任何小标题，DOM 与原实现一致） */
  const groupOf =
    layout === "byPart"
      ? (s: AssemblyStep) => {
          const owner = ownerByStepId[s.id];
          if (!owner) return "";
          if (owner === FINAL_OWNER) return "总装 · 各部位合体";
          return runners.find((r) => r.id === owner)?.name ?? "";
        }
      : undefined;

  /* 视口交互态（zustand store）：直接订阅，与 Canvas 场景跨层共享 */
  const selectedPartId = useWorkbenchView((s) => s.selectedPartId);
  const showGates = useWorkbenchView((s) => s.showGates);
  const explode = useWorkbenchView((s) => s.explode);
  const toggleGates = useWorkbenchView((s) => s.toggleGates);
  const toggleExplode = useWorkbenchView((s) => s.toggleExplode);
  const toggleSelect = useWorkbenchView((s) => s.toggleSelect);

  return (
    <div
      className={cn(styles.drawer, dragDy !== 0 && styles30.drawerDragging)}
      style={{
        /* 高度由档位固定，不跟面板内容走——切四个模块时覆盖范围不变 */
        height: drawerHeightCss(level),
        maxHeight: level === "collapsed" ? undefined : drawerHeightCss(level),
        ...(dragDy !== 0
          ? { transform: `translateY(${dragDy}px)` }
          : { transition: "height 0.22s ease, max-height 0.22s ease, transform 0.22s ease" }),
      }}
    >
      {/* 拖拽把手：上拉逐级占满、下拉回到底边栏（键盘用户仍可用标签行展开/收起） */}
      <div
        className={styles30.drawerGrip}
        role="separator"
        aria-label="拖动调整面板高度"
        aria-orientation="horizontal"
        onPointerDown={onGripPointerDown}
        onPointerMove={onGripPointerMove}
      >
        <span className={styles30.drawerGripBar} aria-hidden />
      </div>
      {/* ---- 面板切换 tab 栏（兼折叠开关：点选中项展开/收起） ---- */}
      <div className={styles.drawerTabs} role="tablist">
        {DRAWER_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={drawerTab === t.key}
            aria-expanded={open && drawerTab === t.key}
            className={cn(styles.drawerTab, drawerTab === t.key && styles.drawerTabActive)}
            onClick={() => activateTab(t.key)}
          >
            {t.label}
            {/* 选中项上的展开/收起方向标（▾ 旋转 -90° 即朝右＝当前收起） */}
            {drawerTab === t.key ? (
              <span
                aria-hidden="true"
                style={{
                  display: "inline-block",
                  marginLeft: 4,
                  fontSize: 11,
                  transition: "transform 0.2s ease",
                  transform: open ? "rotate(0deg)" : "rotate(-90deg)",
                }}
              >
                ▾
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {/* 四面板条件挂载：面板均无内部 state，切换即重建与"保持挂载隐藏"渲染等价，
       * 但条件挂载省去三块隐藏 DOM（移动端抽屉高度敏感）；open=false 时整个
       * drawerBody 不渲染——抽屉收成一行标签 */}
      {open ? (
        <div className={styles.drawerBody}>
        {drawerTab === "runners" ? (
          <RunnersPanel
            runners={runners}
            partsById={partsById}
            installedIds={installedIds}
            ghostIds={ghostIds}
            selectedPartId={selectedPartId}
            toggleSelect={toggleSelect}
            layout={layout}
            runnerProgress={runnerProgress}
            activeRunnerId={activeRunnerId}
            allPartsDone={allPartsDone}
            inFinal={inFinal}
            onSwitchLayout={onSwitchLayout}
            onFocusRunner={onFocusRunner}
          />
        ) : null}
        {drawerTab === "steps" ? (
          <StepsPanel steps={steps} stepIndex={stepIndex} completed={completed} onGoStep={onGoStep} groupOf={groupOf} />
        ) : null}
        {drawerTab === "tools" ? (
          <ToolsPanel
            showGates={showGates}
            toggleGates={toggleGates}
            explode={explode}
            toggleExplode={toggleExplode}
            onBackToStart={() => onGoStep(0)}
            onResetProgress={onResetProgress}
          />
        ) : null}
        {drawerTab === "structure" ? (
          <StructurePanel modelName={modelName} steps={steps} partsById={partsById} stepIndex={stepIndex} />
        ) : null}
        </div>
      ) : null}
    </div>
  );
}
