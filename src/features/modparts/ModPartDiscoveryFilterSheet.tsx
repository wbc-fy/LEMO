"use client";

import { sourceLabels, type PartSource } from "./partSource";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { DISCOVERY_CATEGORIES, DISCOVERY_KINDS, type DiscoveryKind } from "./useModPartDiscovery";
import { normalizeModPartCategories } from "@/lib/config";

interface Props {
  open: boolean;
  onClose: () => void;
  returnFocus: () => void;
  kind: DiscoveryKind;
  source: PartSource;
  applied: string[];
  onConfirm: (kind: DiscoveryKind, categories: string[], source: PartSource) => void;
}

export default function ModPartDiscoveryFilterSheet({ open, onClose, returnFocus, kind, source, applied, onConfirm }: Props) {
  const [type, setType] = useState(kind);
  const [origin, setOrigin] = useState(source);
  const allowMarket = type === "all" || type === "photo";
  const [draft, setDraft] = useState(applied);

  // 关闭不提交草稿，再次打开从已生效条件开始。
  useEffect(() => {
    if (open) {
      setType(kind);
      setOrigin(source);
      setDraft(applied);
    }
  }, [open, kind, source, applied]);

  function toggle(key: string) {
    setDraft(prev => !key ? [] : prev.includes(key)
      ? prev.filter(item => item !== key)
      : normalizeModPartCategories([...prev, key]));
  }

  return (
    <Sheet open={open} onClose={onClose} returnFocus={returnFocus} title="筛选" className="lm-filter-sheet">
      <div className="lm-filter-sheet__body">
        <section className="lm-filter-sheet__section">
          <h3 className="lm-filter-sheet__heading">作品类型</h3>
          <div className="lm-filter-sheet__chips" role="group" aria-label="作品类型">
            {DISCOVERY_KINDS.map(item => (
              <button key={item.key} type="button" className="lm-discovery__cat"
                aria-pressed={type === item.key} onClick={() => setType(item.key)}>
                {item.label}
              </button>
            ))}
          </div>
        </section>
        {type !== "designers" && (
          <section className="lm-filter-sheet__section">
            <h3 className="lm-filter-sheet__heading">模型品类 <span className="lm-filter-sheet__hint">可多选</span></h3>
            <div className="lm-filter-sheet__chips" role="group" aria-label="模型品类（可多选）">
              {DISCOVERY_CATEGORIES.map(item => (
                <button key={item.key || "@all"} type="button" className="lm-discovery__cat"
                  aria-pressed={item.key ? draft.includes(item.key) : !draft.length} onClick={() => toggle(item.key)}>
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        )}
        {allowMarket && (
          <section className="lm-filter-sheet__section">
            <h3 className="lm-filter-sheet__heading">来源</h3>
            <div className="lm-filter-sheet__chips" role="group" aria-label="来源">
              {(Object.keys(sourceLabels) as PartSource[]).map(key => (
                <button key={key} type="button" className="lm-discovery__cat"
                  aria-pressed={origin === key} onClick={() => setOrigin(key)}>
                  {sourceLabels[key]}
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="lm-filter-sheet__actions">
          <Button variant="soft" onClick={() => { setType("all"); setOrigin("all"); setDraft([]); }}>重置</Button>
          <Button variant="primary" block onClick={() => {
            onConfirm(type, type === "designers" ? applied : draft, allowMarket ? origin : "all");
            onClose();
          }}>确认</Button>
        </div>
      </div>
    </Sheet>
  );
}
