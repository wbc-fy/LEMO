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
}: ControlBarProps) {
  return (
    <div className={styles.controlBar}>
      {/* ---- 步骤时间轴：拖动跳转任意已定义步骤，装配状态正确恢复。
            标题独占滑杆下一行（2026-10-24）：不再同排挤占滑杆长度，
            滑杆恒定吃满整行，长短不受文字宽度影响 ---- */}
      <div className={styles.progressRow}>
        <strong className="lm-ellipsis-1">{completed ? "已完成" : currentStepTitle ?? "拼装步骤"}</strong>
        <span>第 {Math.min(stepIndex + (completed ? 0 : 1), total)} / {total} 步</span>
      </div>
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
      <div className={styles.controlsRow}>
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
              {playing ? "暂停播放" : "自动播放"}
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
              安装零件
            </button>
          )}
          <button type="button" className={styles.ctlBtn} aria-label="下一步" onClick={onNext} disabled={completed}>
            <IconStepForward size={15} strokeWidth={2} />
          </button>
      </div>
      <div className={styles.modeRow}>
        <button type="button" className={cn(styles.ctlChip, mode === "quick" && styles.ctlChipActive)} onClick={() => onSwitchMode("quick")} aria-pressed={mode === "quick"}>
          <IconBolt size={13} strokeWidth={2} /> 快速
        </button>
        <button type="button" className={cn(styles.ctlChip, mode === "free" && styles.ctlChipActive)} onClick={() => onSwitchMode("free")} aria-pressed={mode === "free"}>
          <IconWrench size={13} strokeWidth={2} /> 自由
        </button>
        <button type="button" className={styles.ctlChip} onClick={onCycleSpeed} aria-label={`播放速度 ${speed} 倍，点击切换`}>
          {speed}×
        </button>
        <button type="button" className={styles.ctlChip} aria-label="跳过至结尾" onClick={onSkip} disabled={completed}>
          <IconFastForward size={15} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}
