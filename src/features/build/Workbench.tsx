"use client";

/**
 * ============================================================
 * 3D 预拼装工作台（规范 §06）—— M2：已接入真实 3D 渲染
 * ============================================================
 * 说明：
 * - viewport 区域为 React Three Fiber <Canvas> 真实 3D 场景
 *   （Viewport3D.tsx，即首版注释预留的替换位）；WebGL 不可用的
 *   设备自动回退 2D 定位色块层（PartLayer2D.tsx），两层行为一致。
 * - 装配状态机/控制条/抽屉/存档逻辑保持首版不变；视口交互态
 *   （选中零件/水口开关/爆炸视图）迁移至 zustand（workbenchStore.ts），
 *   供 DOM UI 与 Canvas 场景跨层共享，避免 props 钻入 Canvas。
 * - 已实现的关键规范要求：
 *   §06.2 顶部栏/主视窗/控制条/抽屉四段布局；退出前自动保存
 *   §06.3 快速模式（自动播放）/ 自由模式（手动安装）随时切换
 *   §06.4 点击零件高亮显示真实编号与水口；爆炸视图；
 *         时间轴拖动恢复任意前置步骤的正确装配状态；
 *         数据置信度（测试版/已验证）；离开工作台释放资源并记录进度
 *   §06.5 完成徽章 + 虚拟展柜记录（不伪装实体库存）
 * - 鲁棒性：模型包缺失/为空时展示"模型包不可用"状态而非崩溃。
 *
 * 2026-10 模块化重构拆分导览（本文件只保留组合与渲染）：
 * - useBuildSession.ts   —— 装配状态机/断点存档/自动播放/虚拟收藏（全部流程逻辑）
 * - WorkbenchTopbar.tsx  —— 顶部栏（返回/模型名/保存状态/更多）
 * - PartInfoPanel.tsx    —— 选中零件信息浮层
 * - CompleteOverlay.tsx  —— 完成庆祝浮层（成就徽章 + 收入展柜）
 * - ControlBar.tsx       —— 底部控制条（时间轴 + 播放控制 + 模式切换）
 * - WorkbenchDrawer.tsx  —— 底部抽屉四面板（板件/步骤/工具/结构）
 * - SourceInfoSheet.tsx  —— 数据来源与精度弹层
 * 视窗角标 HUD（viewportHud）依赖 selectedPart 派生与 3D/2D 渲染层
 * 同层布局，保留在本文件。
 */
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorBox } from "@/components/ui/States";
import { IconTray } from "@/components/ui/Icons";
import type { BuildModelDetail } from "@/lib/types";
import { cn } from "@/lib/utils";
import CompleteOverlay from "./CompleteOverlay";
import ControlBar from "./ControlBar";
import PartInfoPanel from "./PartInfoPanel";
import PartLayer2D from "./PartLayer2D";
import SourceInfoSheet from "./SourceInfoSheet";
import useBuildSession from "./useBuildSession";
import WorkbenchDrawer from "./WorkbenchDrawer";
import WorkbenchTopbar from "./WorkbenchTopbar";
import { usePartColors } from "./partColors";
import { useWorkbenchView } from "./workbenchStore";
import styles from "./workbench.module.css";
import styles30 from "./workbench30.module.css";

/* 3D 视口按需加载且不做服务端渲染（Canvas 依赖浏览器 API）。
   红线：WorkbenchLoader→Workbench→Viewport3D 两级动态导入链保持原位，
   拆分不得把 Viewport3D 变为静态导入 */
const Viewport3D = dynamic(() => import("./Viewport3D"), {
  ssr: false,
  loading: () => (
    <div className={styles.canvasLoading} role="status">
      3D 场景加载中…
    </div>
  ),
});

interface WorkbenchProps {
  model: BuildModelDetail;
}

export default function Workbench({ model }: WorkbenchProps) {
  const router = useRouter();

  /* ---------- 装配流程状态机（全部状态/存档/操作，详见 useBuildSession.ts 头注） ---------- */
  const {
    steps, parts, runners, total, unavailable,
    stepIndex, playing, speed, mode, completed,
    savedFlash, granted, webglOk,
    installedIds, ghostIds, currentStep, partsById,
    earnedAchievements,
    /* M5-B：按部位自由拼装（linear 默认值下 UI 与旧行为一致） */
    layout, orderedSteps, ownerByStepId, activeRunnerId, inFinal,
    runnerProgress, allPartsDone, switchLayout, focusRunner,
    togglePlaying, goStep, nextStep, prevStep, skipToEnd,
    cycleSpeed, switchMode, resetProgress, grantCollectible,
  } = useBuildSession(model);

  /* ---------- 视口交互态（zustand store）：主文件仅取 HUD 与零件浮层所需项，
     抽屉/工具面板的订阅已内化进 WorkbenchDrawer。
     viewMode 为 M5-A 总览开关（低频态，订阅只为 HUD 话术与 ControlBar chip）；
     3D 层内部的模式消费（PartMesh/Rig/SceneFit）仍走 useFrame 读快照零订阅 ---------- */
  const selectedPartId = useWorkbenchView((s) => s.selectedPartId);
  const showGates = useWorkbenchView((s) => s.showGates);
  const toggleGates = useWorkbenchView((s) => s.toggleGates);
  const selectPart = useWorkbenchView((s) => s.select);
  const viewMode = useWorkbenchView((s) => s.viewMode);
  const toggleViewMode = useWorkbenchView((s) => s.toggleViewMode);

  /* 零件改色：进入工作台/换型号时按型号从本机档恢复覆盖表。
     不需要抢在首帧前读完——PartMesh 每帧读 store 快照，hydrate 后下一帧
     即上色，最坏情况是一帧出厂色的闪现，不影响点选改色的即时性。 */
  useEffect(() => {
    usePartColors.getState().hydrate(model.id);
  }, [model.id]);

  /* 「更多」弹层开关：主文件纯 UI 态（数据来源/精度） */
  const [moreOpen, setMoreOpen] = useState(false); // 数据来源/精度弹层

  /* 选中零件派生：依赖 zustand 视口态，故留在主文件（不进 useBuildSession） */
  const selectedPart = selectedPartId ? partsById[selectedPartId] : undefined;
  const hasGates = parts.some(part => part.gates?.length);

  /* ---------- 模型包不可用（§09.2 状态矩阵） ---------- */
  if (unavailable) {
    return (
      <div className={styles.wrap} style={{ justifyContent: "center" }}>
        <ErrorBox
          title="模型包不可用"
          desc={model?.sourceNote ?? "该型号的三维资料尚未完成核验，暂不开放工作台体验。"}
          onRetry={() => router.push("/build")}
        />
      </div>
    );
  }

  /* ---------- 渲染：四段布局（顶栏 / 主视窗+控制条 / 抽屉 / 弹层） ---------- */
  return (
    <div className={styles.wrap}>
      {/* ============ 顶部栏：返回 / 模型名 / 保存状态 / 更多 ============ */}
      <WorkbenchTopbar
        modelName={model.name}
        integrity={model.integrity}
        savedFlash={savedFlash}
        onBack={() => router.push("/build")}
        onOpenSource={() => setMoreOpen(true)}
      />

      {/* 桌面端左右分栏时，左列包含视窗+控制条；移动端纵向排列 */}
      <div className={styles.mainCol}>
        {/* ============ 中间主视窗 ============ */}
        <div className={styles.viewport} role="application" aria-label="3D 装配视窗">
          {/* ---- 视窗角标（指南 30：视图开关靠上）：
              左上 = 当前视图名；右上竖排 = 总览 / 水口；
              底部居中 = 手势提示（真机双指缩放，桌面拖动旋转） ---- */}
          <div className={styles.viewportHud}>
            {/* 角标话术优先级：总览 > 选中零件 > 当前步骤 > 已完成。
                M5-B：byPart 下步骤话术带部位/总装上下文，序号用有效序列位置 */}
            <span className={styles30.viewLabel}>
              {selectedPart
                ? `零件 ${selectedPart.code} · ${selectedPart.name}`
                : viewMode === "overview"
                  ? `全板件总览 · ${runners.length} 组板件 · ${parts.length} 件零件`
                  : currentStep && stepIndex < total
                    ? layout === "byPart"
                      ? `步骤 ${stepIndex + 1}/${total} · ${
                          inFinal
                            ? "总装"
                            : `部位「${runners.find((r) => r.id === activeRunnerId)?.name ?? "—"}」`
                        }`
                      : `步骤 ${currentStep.index}/${total}`
                    : `已完成 ${total}/${total}`}
            </span>
            <span className={styles30.viewStack}>
              <button
                type="button"
                className={cn(styles30.viewBtn, viewMode === "overview" && styles30.viewBtnActive)}
                onClick={toggleViewMode}
                aria-pressed={viewMode === "overview"}
                aria-label="全板件总览"
                disabled={!webglOk}
                title={!webglOk ? "总览需要 3D 渲染支持（当前设备已回退 2D 视图）" : "平铺预览盒内全部零件"}
              >
                <IconTray size={18} strokeWidth={1.9} />
              </button>
              {hasGates && (
                <button
                  type="button"
                  className={cn(styles30.viewBtn, showGates && styles30.viewBtnActive)}
                  aria-pressed={showGates}
                  onClick={toggleGates}
                >
                  ● 水口标记 {showGates ? "开" : "关"}
                </button>
              )}
            </span>
          </div>

          {/* ============ 视窗渲染层（M2） ============
              真实 3D（React Three Fiber）优先；WebGL 不可用回退 2D 色块。
              装配状态（已安装/幽灵/隐藏）由 useBuildSession 派生，两层同源。 */}
          {webglOk ? (
            <Viewport3D modelId={model.id} parts={parts} installedIds={installedIds} ghostIds={ghostIds} />
          ) : (
            <PartLayer2D parts={parts} installedIds={installedIds} ghostIds={ghostIds} />
          )}

          {/* 手势提示由 Viewport3D 自带（底部居中），此处不再重复渲染 */}

          {/* ---- 选中零件信息浮层：编号 / 名称 / 水口列表 / 所属板件 ---- */}
          {selectedPart ? (
            <PartInfoPanel
              part={selectedPart}
              runnerName={runners.find((r) => r.id === selectedPart.runnerId)?.name ?? "—"}
              installed={installedIds.has(selectedPart.id)}
              isBeta={model.integrity === "beta"}
              onClose={() => selectPart(null)}
            />
          ) : null}

          {/* ============ 完成庆祝浮层 ============
              总览模式下让位（M5-A）：用户主动进入全板件总览时，浮层不得遮挡
              平铺视口与零件点选；退出总览浮层自动回归（completed 态未变） */}
          {completed && viewMode !== "overview" ? (
            <CompleteOverlay
              modelName={model.name}
              mode={mode}
              speed={speed}
              achievements={earnedAchievements}
              granted={granted}
              onGrant={grantCollectible}
              onGoCabinet={() => router.push("/cabinet")}
              onResetProgress={resetProgress}
            />
          ) : null}
        </div>

        {/* ============ 底部步骤区：步骤标题 + 细进度 + 三列操作 ============ */}
        <ControlBar
          stepIndex={stepIndex}
          total={total}
          completed={completed}
          mode={mode}
          playing={playing}
          speed={speed}
          currentStepTitle={currentStep?.title}
          onGoStep={goStep}
          onTogglePlay={togglePlaying}
          onPrev={prevStep}
          onNext={nextStep}
          onSkip={skipToEnd}
          onCycleSpeed={cycleSpeed}
          onSwitchMode={switchMode}
        />
      </div>

      {/* ============ 底部抽屉：板件清单 / 步骤 / 工具 / 结构 ============
          M5-B：steps 传有效步骤序列（linear 下与 steps 引用相等，抽屉 DOM
          零变化；byPart 下步骤/结构面板随重排序列显示，并出部位分组标题） */}
      <WorkbenchDrawer
        hasGates={hasGates}
        modelName={model.name}
        runners={runners}
        steps={orderedSteps}
        partsById={partsById}
        stepIndex={stepIndex}
        completed={completed}
        installedIds={installedIds}
        ghostIds={ghostIds}
        onGoStep={goStep}
        onResetProgress={resetProgress}
        layout={layout}
        ownerByStepId={ownerByStepId}
        runnerProgress={runnerProgress}
        activeRunnerId={activeRunnerId}
        allPartsDone={allPartsDone}
        inFinal={inFinal}
        onSwitchLayout={switchLayout}
        onFocusRunner={focusRunner}
      />

      {/* ============ 更多：数据来源与精度级别（§06.2 顶部栏要求） ============ */}
      <SourceInfoSheet open={moreOpen} onClose={() => setMoreOpen(false)} model={model} />
    </div>
  );
}
