"use client";

/**
 * 「更多」弹层：数据来源与精度级别（规范 §06.2 顶部栏要求）。
 * 2026-10 模块化重构自 Workbench.tsx 拆出，DOM 与文案逐字迁移。
 * 纯展示组件：开关状态（moreOpen）留在 Workbench 主文件。
 */
import Sheet from "@/components/ui/Sheet";
import { IntegrityBadge } from "@/components/ui/Badges";
import type { BuildModelDetail } from "@/lib/types";

interface SourceInfoSheetProps {
  open: boolean;
  onClose: () => void;
  model: BuildModelDetail;
}

export default function SourceInfoSheet({ open, onClose, model }: SourceInfoSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="数据来源与精度">
      <div className="lm-col" style={{ gap: 12 }}>
        {/* ---- 精度徽章 + 规模/时长概要 ---- */}
        <div className="lm-row" style={{ gap: 8 }}>
          <IntegrityBadge integrity={model.integrity} />
          <span className="lm-muted">
            {model.partsCount} 零件 · {model.stepsCount} 步骤
            {model.estQuickMinutes ? ` · 快速体验约 ${model.estQuickMinutes} 分钟` : " · 预计时长待验证"}
          </span>
        </div>
        {/* ---- 来源与授权说明（型号资料包自带） ---- */}
        <p className="lm-muted">{model.sourceNote}</p>
        <p className="lm-muted">
          水口标记仅供参考，未标注不代表没有水口。实际位置、卡扣松紧与装配顺序请核对实物和说明书。
        </p>
      </div>
    </Sheet>
  );
}
