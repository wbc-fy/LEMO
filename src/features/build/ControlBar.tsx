"use client";

/**
 * 底部步骤区（指南 30 版式）：单行步骤标题 + 「第 N / M 步」→ 细进度条 →
 * 上一/主按钮/下一 三列 → 次级行（快速/自由、跳过、速度）。
 *
 * 兼容锚点（verify-3d 逐字依赖，一字不可改）：
 * - 主按钮 aria-label：快速「播放 / 暂停」、自由「安装当前零件」
 * - 「上一步」「下一步」「跳过至结尾」「播放速度 N 倍，点击切换」
 * - 时间轴 aria-label「拼装步骤时间轴」（可拖动跳转、状态快照由父级保证）
 *
 * M5-A 增量：全板件总览 chip 已移到视窗角标竖排（指南 30「视图开关靠上」），
 * 本组件不再持有总览。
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
import styles30 from "./workbench30.module.css";

interface ControlBarProps {
  stepIndex: number;
  total: number;
  completed: boolean;
  mode: "quick" | "free";
  playing: boolean;
  speed: number;
  /** 当前步骤标题（单行，省略号截断）；undefined 时显示空串 */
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
  const shown = Math.min(stepIndex + (completed ? 0 : 1), total);
  const primaryLabel = mode === "quick" ? (playing ? "暂停" : "播放") : "安装当前零件";

  return (
    <div className={styles.controlBar}>
      {/* 单行：步骤标题 + 第 N / M 步 */}
      <div className={styles30.stepHead}>
        <span className={styles30.stepTitle}>{completed ? "已完成" : currentStepTitle ?? ""}</span>
        <span className={styles30.stepCount}>
          第 {completed ? total : shown} / {total} 步
        </span>
      </div>

      {/* 细进度条 = 可拖动时间轴（§06.4 状态跳转；拖动恢复任意前置步骤） */}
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

      {/* 上一 / 主按钮 / 下一 */}
      <div className={styles30.controlRow}>
        <button type="button" className={styles.ctlBtn} aria-label="上一步" onClick={onPrev} disabled={stepIndex === 0}>
          <IconStepBack size={18} strokeWidth={2} />
        </button>
        {mode === "quick" ? (
          <button
            type="button"
            className={styles30.ctlPrimaryWide}
            aria-label={primaryLabel}
            onClick={onTogglePlay}
            disabled={completed}
          >
            {playing ? <IconPause size={17} strokeWidth={2.4} /> : <IconPlay size={17} strokeWidth={2.4} />}
            <span>{completed ? "已完成" : primaryLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            className={styles30.ctlPrimaryWide}
            aria-label="安装当前零件"
            onClick={onNext}
            disabled={completed}
          >
            <IconWrench size={17} strokeWidth={2.2} />
            <span>{completed ? "已完成" : "安装零件"}</span>
          </button>
        )}
        <button type="button" className={styles.ctlBtn} aria-label="下一步" onClick={onNext} disabled={completed}>
          <IconStepForward size={18} strokeWidth={2} />
        </button>
      </div>

      {/* 次级行：流程模式 / 跳过 / 速度（低频，弱化呈现） */}
      <div className={styles30.controlSecondary}>
        <button
          type="button"
          className={cn(styles.ctlChip, mode === "quick" && styles.ctlChipActive)}
          onClick={() => onSwitchMode("quick")}
          aria-pressed={mode === "quick"}
        >
          <IconBolt size={13} strokeWidth={2} />
          快速
        </button>
        <button
          type="button"
          className={cn(styles.ctlChip, mode === "free" && styles.ctlChipActive)}
          onClick={() => onSwitchMode("free")}
          aria-pressed={mode === "free"}
        >
          <IconWrench size={13} strokeWidth={2} />
          自由
        </button>
        <button type="button" className={styles.ctlChip} aria-label="跳过至结尾" onClick={onSkip} disabled={completed}>
          <IconFastForward size={13} strokeWidth={2} />
          跳过
        </button>
        <button type="button" className={styles.ctlChip} onClick={onCycleSpeed} aria-label={`播放速度 ${speed} 倍，点击切换`}>
          {speed}×
        </button>
      </div>
    </div>
  );
}
