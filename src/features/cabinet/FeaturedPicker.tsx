"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import type { OwnedModel } from "@/lib/types";
import { coverSource, maxFeatured } from "./featured";
import s from "./gallery.module.css";

interface Props {
  models: OwnedModel[];
  initial: string[];
  onClose: () => void;
  onSave: (ids: string[]) => void;
}

export default function FeaturedPicker({ models, initial, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(initial);
  const choices = models.filter(coverSource);
  function toggle(id: string) {
    setDraft((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length < maxFeatured
          ? [...prev, id]
          : prev,
    );
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title="挑选镇柜之作"
      headerExtra={
        <Button size="sm" variant="primary" onClick={() => onSave(draft)}>
          保存布展
        </Button>
      }
    >
      <div className={s.instructions}>
        <strong aria-live="polite">
          已选 {draft.length} / {maxFeatured}
        </strong>
        <button type="button" onClick={() => setDraft([])} disabled={!draft.length}>
          恢复自动展示
        </button>
      </div>
      <p className={s.hint}>
        按点选顺序轮播，第一件做封面。再次点击取消，留空时自动展示有照片的藏品。仅在本机生效。
      </p>
      <div className={s.choices}>
        {choices.map((model) => {
          const order = draft.indexOf(model.id);
          return (
            <button
              type="button"
              key={model.id}
              aria-pressed={order >= 0}
              disabled={order < 0 && draft.length >= maxFeatured}
              onClick={() => toggle(model.id)}
              aria-label={"选择 " + model.modelName}
            >
              <img src={coverSource(model)} alt="" loading="lazy" />
              {order >= 0 && <b>{order === 0 ? "01 封面" : "0" + (order + 1)}</b>}
              <span>{model.modelName}</span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
