"use client";

/**
 * 藏品选择器（内嵌展开，遵守"模态禁止多层嵌套"约束 §04.2）。
 * 2026-10 模块化重构自 CollectionEditor.tsx 拆出，DOM 与文案逐字迁移。
 * pickedIds（勾选暂存）内化：原实现打开前 setPickedIds([]) 的清空语义
 *   由「条件挂载 = 每次打开全新 state」等价承接，行为不变。
 * 纯挑选组件：确认后的建块（addBlock）由父级 onConfirm 承接。
 */
import { useState } from "react";
import Button from "@/components/ui/Button";
import type { OwnedModel } from "@/lib/types";

interface ModelPickerProps {
  ownModels: OwnedModel[];
  onConfirm: (ids: string[]) => void;
  onCancel: () => void;
}

export default function ModelPicker({ ownModels, onConfirm, onCancel }: ModelPickerProps) {
  const [pickedIds, setPickedIds] = useState<string[]>([]);

  return (
    <div className="lm-panel lm-col" style={{ padding: 12, gap: 10 }}>
      <span className="lm-field__label">选择藏品（引用，不重复上传）</span>
      {(ownModels ?? []).length === 0 ? (
        <p className="lm-meta">展柜里还没有藏品，先去添加第一件吧</p>
      ) : (
        <div style={{ maxHeight: 220, overflowY: "auto" }} className="lm-col">
          {ownModels.map((m) => {
            const checked = pickedIds.includes(m.id);
            return (
              <label key={m.id} className="lm-row" style={{ cursor: "pointer", minHeight: 44 }}>
                <input type="checkbox" checked={checked} onChange={() => setPickedIds((ids) => (checked ? ids.filter((x) => x !== m.id) : [...ids, m.id]))} />
                <span>{m.cover.emoji}</span>
                <span className="lm-ellipsis-1">{m.modelName}</span>
              </label>
            );
          })}
        </div>
      )}
      <div className="lm-row" style={{ gap: 8 }}>
        <Button
          size="sm"
          disabled={pickedIds.length === 0}
          onClick={() => onConfirm(pickedIds)}
        >
          添加所选（{pickedIds.length}）
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>取消</Button>
      </div>
    </div>
  );
}
