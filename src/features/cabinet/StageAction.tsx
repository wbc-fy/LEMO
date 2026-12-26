"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { useEffect, useState } from "react";
import { confirmAction } from "@/components/ui/ActionDialog";
import { IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import type { OwnedModel } from "@/lib/types";
import { getCabinetStage, saveCabinetStage } from "@/lib/api";
import { storageSet } from "@/lib/utils";
import { coverSource, featuredKey, maxFeatured } from "./featured";
import styles from "./detail.module.css";

interface Props {
  inMenu?: boolean;
  model: OwnedModel;
  ids: string[];
  onChange: (next: string[]) => void;
  onPhoto?: (model: OwnedModel) => void;
}

export default function StageAction({ model, ids, onChange, onPhoto, inMenu }: Props) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const active = ids.includes(model.id);
  async function toggle() {
    if (!active && !model.isPublic) {
      toast.show("请先在编辑中选择公开展示", "info");
      onPhoto?.(model);
      return;
    }
    if (!coverSource(model)) {
      toast.show("先给这件藏品补一张照片，再放上展台", "info");
      onPhoto?.(model);
      return;
    }
    if (!active && ids.length >= maxFeatured &&
        !await confirmAction("展台已满", "已选 5 件。要用这件替换最后一件，并放在首位吗？")) return;
    const next = active ? ids.filter(id => id !== model.id) : [model.id, ...ids].slice(0, maxFeatured);
    const preview = location.protocol === "file:" || process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock";
    setSaving(true);
    try {
      if (preview) {
        if (!storageSet(featuredKey(model.ownerId), next)) throw new Error();
      } else {
        await saveCabinetStage(model.ownerId, ids, next);
      }
      onChange(next);
      toast.show(preview ? "仅在离线副本中预览" : !active ? "已放在公开展台首位" :
        next.length ? "已从公开展台撤下" : "已恢复自动展示有照片的藏品");
    } catch (err) {
      const status = (err as {status?: number}).status;
      toast.show(status === 409 ? "展台已在其他设备更新，请刷新后再试" :
        status === 400 ? "请确认藏品和照片已同步后再试" : "展台未保存，请检查网络和登录状态后重试", "error");
    } finally {
      setSaving(false);
    }
  }
  const label = <><IconStar size={17} filled={active} />{active ? "从展台撤下" : "放上展台"}</>;
  if (inMenu) {
    return <Menu.Item className="lm-choice-item" disabled={saving} onSelect={() => void toggle()}>{label}</Menu.Item>;
  }
  return (
    <button type="button" disabled={saving} data-drawer-action className={styles.stageAction} onClick={() => void toggle()}>
      {label}
    </button>
  );
}

// 独立展品链接也允许本人调整公开展台，访客看不到此入口。
export function OwnerStageAction({ model }: { model: OwnedModel }) {
  const { user, isLoggedIn } = useAuth();
  const [ids, setIds] = useState<string[]>();
  const own = isLoggedIn && user?.id === model.ownerId;
  useEffect(() => {
    if (!own) return;
    let active = true;
    void getCabinetStage(model.ownerId).then(items => {
      if (active) setIds(items.map(item => item.id));
    });
    return () => { active = false; };
  }, [own, model.ownerId]);
  if (!own || !ids) return null;
  return <StageAction model={model} ids={ids} onChange={setIds} />;
}
