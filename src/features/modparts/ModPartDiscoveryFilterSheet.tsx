"use client";

/**
 * 改件发现页「筛选」底部抽屉（Batch 02B）
 *
 * 设计口径：
 * - **草稿态**：打开时从"已生效条件"重新起草；抽屉内所有点选只改草稿，
 *   点「确认」才 onConfirm 提交，关闭/取消/Escape 都丢弃草稿（不改变已生效条件）。
 * - **重置只清本抽屉负责的维度**（模型品类），不碰关键词、排序、一级作品类型。
 * - 多选 = 同维度 OR；不选 = 全部品类。
 * - 复用全局 Sheet（Radix：焦点陷阱、遮罩/Escape 关闭、背景滚动锁定、关闭后焦点归还）
 *   与 Button / 现有胶囊视觉（`.lm-discovery__cat`），不自造弹层。
 */
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { DISCOVERY_CATEGORIES } from "@/features/modparts/useModPartDiscovery";
import { normalizeModPartCategories } from "@/lib/config";

export default function ModPartDiscoveryFilterSheet({
  open,
  onClose,
  applied,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  /** 已生效的品类（不含「全部」） */
  applied: string[];
  onConfirm: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(applied);

  /* 每次打开都以当前生效条件为草稿起点（上次取消的草稿不残留） */
  useEffect(() => {
    if (open) setDraft(applied);
    // applied 只在打开时取一次：抽屉打开期间外部条件变化不应打断正在编辑的草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (key: string) => {
    setDraft((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : normalizeModPartCategories([...prev, key])
    );
  };

  const options = DISCOVERY_CATEGORIES.filter((item) => item.key);

  return (
    <Sheet open={open} onClose={onClose} title="筛选" className="lm-filter-sheet">
      <div className="lm-filter-sheet__body">
        <section className="lm-filter-sheet__section" aria-labelledby="lm-filter-cat-heading">
          <h3 className="lm-filter-sheet__heading" id="lm-filter-cat-heading">
            模型品类
          </h3>
          <div className="lm-filter-sheet__chips" role="group" aria-label="模型品类（可多选）">
            {options.map((item) => {
              const checked = draft.includes(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={checked}
                  className={checked ? "lm-discovery__cat lm-discovery__cat--active" : "lm-discovery__cat"}
                  onClick={() => toggle(item.key)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <p className="lm-filter-sheet__hint">未选择表示全部品类，可多选</p>
        </section>

        <div className="lm-filter-sheet__actions">
          <Button variant="soft" onClick={() => setDraft([])}>
            重置
          </Button>
          <Button
            variant="primary"
            block
            onClick={() => {
              onConfirm(normalizeModPartCategories(draft));
              onClose();
            }}
          >
            确认
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
