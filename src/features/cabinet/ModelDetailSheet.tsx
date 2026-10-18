"use client";

/**
 * 藏品详情抽屉（点击实体卡片进入；只读展示，不含编辑动作）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 展示字段：封面大图 / 名称 / 品牌、盒数与入手价格徽标 / 备注 / 制作日志 / 入库时间。
 */
import Sheet from "@/components/ui/Sheet";
import Cover from "@/components/ui/Cover";
import type { OwnedModel } from "@/lib/types";
import { formatDate } from "@/lib/utils";

interface ModelDetailSheetProps {
  model: OwnedModel | null;
  onClose: () => void;
}

export default function ModelDetailSheet({ model, onClose }: ModelDetailSheetProps) {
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
        </div>
      ) : null}
    </Sheet>
  );
}
