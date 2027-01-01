"use client";

/**
 * 工作台顶部栏（规范 §06.2）：返回 / 模型名 / 精度徽章 / 保存状态 / 更多入口。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 纯展示组件：路由跳转与弹层开关由父级以回调传入。
 */
import { IntegrityBadge } from "@/components/ui/Badges";
import { IconChevronLeft } from "@/components/ui/Icons";
import BuildRecovery from "./BuildRecovery";
import type { BuildModelDetail } from "@/lib/types";
import styles from "./workbench.module.css";

interface WorkbenchTopbarProps {
  model: BuildModelDetail;
  onPause: () => void;
  /** 「✓ 已保存」闪现（自动保存 effect 驱动，opacity 0/1 切换不引起布局跳动） */
  savedFlash: boolean;
  onBack: () => void;
  /** 右上角「⋯」：打开数据来源与精度弹层 */
  onOpenSource: () => void;
}

export default function WorkbenchTopbar({
  model,
  onPause,
  savedFlash,
  onBack,
  onOpenSource,
}: WorkbenchTopbarProps) {
  return (
    <div className={styles.topbar}>
      <button
        type="button"
        className="lm-icon-btn"
        aria-label="退出工作台"
        onClick={onBack}
      >
        <IconChevronLeft size={22} strokeWidth={2} />
      </button>
      <span className={styles.topbarTitle}>{model.name}</span>
      <IntegrityBadge integrity={model.integrity} />
      <BuildRecovery modelId={model.id} total={model.steps?.length ?? 0} onPause={onPause}>
        <span className={styles.savedTip} style={{ opacity: savedFlash ? 1 : 0 }} aria-live="polite">
          ✓ 已保存
        </span>
      </BuildRecovery>
      <button type="button" className="lm-icon-btn" aria-label="查看数据来源与精度" onClick={onOpenSource}>
        ⋯
      </button>
    </div>
  );
}
