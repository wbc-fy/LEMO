"use client";

/**
 * 底部控制条（规范 §06.2/§06.3）：步骤时间轴 + 播放控制 + 模式切换。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM/aria-label/文案逐字迁移
 * （verify-3d 以 aria-label「下一步」「上一步」等定位按钮，一字不可改）。
 * 纯展示组件：全部状态与操作由父级（useBuildSession 返回值）传入。
 * M5-A 增量：左组第三枚「总览」chip（aria-label「全板件总览」为全新锚点，
 * 不触碰既有断言）；总览是视口态（zustand viewMode），与 quick/free 流程
 * 模式正交——三枚 chip 同排但语义分界，前两枚管播放风格、第三枚管视图。
 */
import {
  IconBolt,
  IconFastForward,
  IconPause,
  IconPlay,
  IconStepBack,
  IconStepForward,
  IconTray,
  IconWrench,
} from "@/components/ui/Icons";
import { cn } from "@/lib/utils";
import styles from "./workbench.module.css";

interface ControlBarProps {
  stepIndex: number;
  total: number;
  completed: boolean;
  mode: "quick" | "free";
  playing: boolean;
  speed: number;
  /** 当前步骤标题（时间轴下方独立一行）；undefined 时显示空串 */
  currentStepTitle?: string;
  onGoStep: (index: number) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSkip: () => void;
  onCycleSpeed: () => void;
  onSwitchMode: (next: "quick" | "free") => void;
  /** 全板件总览开关态（M5-A，视口态与流程模式正交） */
  overview: boolean;
  /** 2D 回退（WebGL 不可用）时禁用总览：平铺多角度观察是 3D 专属能力 */
  overviewDisabled?: boolean;
  onToggleOverview: () => void;
}

export default function ControlBar({
  stepIndex,
  total,
  completed,
  mode,
  playing,
  speed,
  currentStepTitle,
  onGoStep,
  onTogglePlay,
  onPrev,
  onNext,
  onSkip,
  onCycleSpeed,
  onSwitchMode,
  overview,
  overviewDisabled,
  onToggleOverview,
}: ControlBarProps) {
  return (
    <div className={styles.controlBar}>
      {/* ---- 步骤时间轴：拖动跳转任意已定义步骤，装配状态正确恢复。
            标题独占滑杆下一行（2026-10-24）：不再同排挤占滑杆长度，
            滑杆恒定吃满整行，长短不受文字宽度影响 ---- */}
      <div className={styles.progressRow}>
        <span style={{ flex: "none" }}>
          {Math.min(stepIndex + (completed ? 0 : 1), total)}/{total}
        </span>
        <input
          className={styles.timeline}
          type="range"
          min={0}
          max={total}
          step={1}
          value={stepIndex}
          aria-label="拼装步骤时间轴"
          onChange={(e) => onGoStep(Number(e.target.value))}
        />
      </div>
      {/* 步骤标题：恒占一行——空标题也保留行位，步骤切换时控制行不跳动 */}
      <p className="lm-meta lm-ellipsis-1" style={{ margin: 0, minHeight: 18 }}>
        {completed ? "已完成" : currentStepTitle ?? ""}
      </p>
      {/* ---- 播放控制行：模式切换（左） + 步进/播放/速度（右） ---- */}
      <div className={styles.controlsRow}>
        <span className="lm-row" style={{ gap: 6 }}>
          {/* 模式切换：随时可切回自动流程（§06.3） */}
          <button type="button" className={cn(styles.ctlChip, mode === "quick" && styles.ctlChipActive)} onClick={() => onSwitchMode("quick")} aria-pressed={mode === "quick"}>
            <IconBolt size={13} strokeWidth={2} />
            快速
          </button>
          <button type="button" className={cn(styles.ctlChip, mode === "free" && styles.ctlChipActive)} onClick={() => onSwitchMode("free")} aria-pressed={mode === "free"}>
            <IconWrench size={13} strokeWidth={2} />
            自由
          </button>
          {/* 全板件总览（M5-A）：盒内所有零件 3D 平铺，自由多角度观察与放大 */}
          <button
            type="button"
            className={cn(styles.ctlChip, overview && styles.ctlChipActive)}
            onClick={onToggleOverview}
            aria-pressed={overview}
            aria-label="全板件总览"
            disabled={overviewDisabled}
            title={overviewDisabled ? "总览需要 3D 渲染支持（当前设备已回退 2D 视图）" : "平铺预览盒内全部零件"}
          >
            <IconTray size={13} strokeWidth={2} />
            总览
          </button>
        </span>
        <span className="lm-row" style={{ gap: 6 }}>
          <button type="button" className={styles.ctlBtn} aria-label="上一步" onClick={onPrev} disabled={stepIndex === 0}>
            <IconStepBack size={15} strokeWidth={2} />
          </button>
          {mode === "quick" ? (
            <button
              type="button"
              className={cn(styles.ctlBtn, styles.ctlBtnPrimary)}
              aria-label={playing ? "暂停" : "播放"}
              onClick={onTogglePlay}
              disabled={completed}
            >
              {playing ? <IconPause size={16} strokeWidth={2} /> : <IconPlay size={16} strokeWidth={2} />}
            </button>
          ) : (
            /* 自由模式：主按钮变为"安装"（简化取件/修件交互） */
            <button
              type="button"
              className={cn(styles.ctlBtn, styles.ctlBtnPrimary)}
              aria-label="安装当前零件"
              onClick={onNext}
              disabled={completed}
            >
              <IconWrench size={16} strokeWidth={2} style={{ verticalAlign: "-3px" }} />
            </button>
          )}
          <button type="button" className={styles.ctlBtn} aria-label="下一步" onClick={onNext} disabled={completed}>
            <IconStepForward size={15} strokeWidth={2} />
          </button>
          <button type="button" className={styles.ctlBtn} aria-label="跳过至结尾" onClick={onSkip} disabled={completed}>
            <IconFastForward size={15} strokeWidth={2} />
          </button>
          <button type="button" className={styles.ctlChip} onClick={onCycleSpeed} aria-label={`播放速度 ${speed} 倍，点击切换`}>
            {speed}×
          </button>
        </span>
      </div>
    </div>
  );
}
