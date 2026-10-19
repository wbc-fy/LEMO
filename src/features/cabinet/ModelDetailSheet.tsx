"use client";

/**
 * 藏品详情抽屉（点击实体卡片进入）。
 * 展示字段：封面大图 / 名称 / 品牌、盒数与入手价格徽标 / 备注 / 制作日志 / 入库时间。
 * 批次3：own 模式（/cabinet）解禁编辑与删除；public 只读浏览（/u/[handle]）不显示动作。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 */
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import Cover from "@/components/ui/Cover";
import type { OwnedModel } from "@/lib/types";
import { formatDate } from "@/lib/utils";

interface ModelDetailSheetProps {
  model: OwnedModel | null;
  onClose: () => void;
  /** 批次3：own 模式可编辑/删除（public 浏览模式留空 = 只读） */
  canEdit?: boolean;
  onEdit?: (model: OwnedModel) => void;
  onDelete?: (model: OwnedModel) => void;
}

export default function ModelDetailSheet({
  model,
  onClose,
  canEdit,
  onEdit,
  onDelete,
}: ModelDetailSheetProps) {
  /* 删除前二次确认（不可逆）；确认后交父组件落 api + 更新列表 */
  const confirmDelete = () => {
    if (!model) return;
    if (window.confirm(`删除「${model.modelName}」？此操作不可撤销。`)) {
      onDelete?.(model);
    }
  };

  return (
    <Sheet open={Boolean(model)} onClose={onClose} title="藏品详情">
      {model ? (
        <div className="lm-col" style={{ gap: 12 }}>
          <Cover cover={model.cover} ratio="16-9" emojiSize={52} rounded />
          <div>
            <h3 style={{ fontSize: 18, fontWeight: 700 }}>{model.modelName}</h3>
            <div className="lm-row" style={{ gap: 8, marginTop: 6 }}>
              {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
              {model.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{model.boxes} 盒</span> : null}
              {model.price != null ? <span className="lm-badge lm-badge--neutral">入手 ¥{model.price}</span> : null}
            </div>
          </div>
          {model.note ? <p className="lm-muted">{model.note}</p> : null}
          {model.buildLog?.length ? (
            <div className="lm-panel lm-col" style={{ padding: 12, gap: 6 }}>
              <span className="lm-field__label">制作日志</span>
              {model.buildLog.map((line, i) => (
                <span key={i} className="lm-meta">· {line}</span>
              ))}
            </div>
          ) : null}
          <p className="lm-meta">入库时间：{formatDate(model.addedAt)}</p>

          {/* 批次3：own 模式的编辑 / 删除入口（一个视图仅一个主动作，编辑用次要色、删除用危险色） */}
          {canEdit ? (
            <div className="lm-row" style={{ gap: 10, marginTop: 4 }}>
              <Button variant="secondary" style={{ flex: 1 }} onClick={() => onEdit?.(model)}>
                编辑
              </Button>
              <Button variant="danger" style={{ flex: 1 }} onClick={confirmDelete}>
                删除
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
