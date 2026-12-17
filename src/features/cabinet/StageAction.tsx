"use client";

import { useEffect, useState } from "react";
import { confirmAction } from "@/components/ui/ActionDialog";
import { IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import type { OwnedModel } from "@/lib/types";
import { storageGet, storageSet } from "@/lib/utils";
import { coverSource, featuredKey, maxFeatured } from "./featured";
import styles from "./detail.module.css";

interface Props {
  model: OwnedModel;
  ids: string[];
  onChange: (next: string[]) => void;
  onPhoto?: (model: OwnedModel) => void;
}

export default function StageAction({ model, ids, onChange, onPhoto }: Props) {
  const toast = useToast();
  const active = ids.includes(model.id);
  async function toggle() {
    if (!coverSource(model)) {
      toast.show("先给这件藏品补一张照片，再放上展台", "info");
      onPhoto?.(model);
      return;
    }
    if (!active && ids.length >= maxFeatured &&
        !await confirmAction("展台已满", "已选 5 件。要用这件替换最后一件，并放在首位吗？")) return;
    const next = active ? ids.filter(id => id !== model.id) : [model.id, ...ids].slice(0, maxFeatured);
    if (!storageSet(featuredKey(model.ownerId), next)) {
      toast.show("本机无法保存展台设置，请检查浏览器存储", "error");
      return;
    }
    onChange(next);
    toast.show(!active ? "已放在本机展台首位" : next.length ? "已从本机展台撤下" : "已恢复自动展示有照片的藏品");
  }
  return (
    <button type="button" data-drawer-action className={styles.stageAction} onClick={() => void toggle()}>
      <IconStar size={16} filled={active} />{active ? "从展台撤下" : "放上展台"}
    </button>
  );
}

// 独立展品链接也允许本人调整本机展台，访客看不到此入口。
export function OwnerStageAction({ model }: { model: OwnedModel }) {
  const { user, isLoggedIn } = useAuth();
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const stored = storageGet<unknown>(featuredKey(model.ownerId), []);
    setIds(Array.isArray(stored) ? stored.filter(id => typeof id === "string") : []);
  }, [model.ownerId]);
  if (!isLoggedIn || !user || user.id !== model.ownerId) return null;
  return <StageAction model={model} ids={ids} onChange={setIds} />;
}
