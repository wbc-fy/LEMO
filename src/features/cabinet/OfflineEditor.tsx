"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { persistedUserId, sessionUserId } from "@/lib/pocketbase";
import type { OwnedModel } from "@/lib/types";
import AddItemSheet from "./AddItemSheet";
import { localDraftModels } from "./editDraft";
import { readSnapshot } from "./offline";
import { offlinePhotos } from "./offlineAssets";

// 不挂正常展柜、导航、上传队列或社区页面。只打开原账号已经存到本机的编辑稿。
export default function OfflineEditor({ owner }: { owner: string }) {
  const [items, setItems] = useState<OwnedModel[]>();
  const [editing, setEditing] = useState<OwnedModel>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const urls = new Set<string>();
    const release = () => urls.forEach(url => URL.revokeObjectURL(url));
    void (async () => {
      const snap = await readSnapshot(owner);
      if (!active) return;
      if (!snap) return setItems([]);
      const models = await localDraftModels(owner, snap.models);
      if (!active) return;
      await offlinePhotos(owner, { models, sets: [], virtual: [], stage: [] }).catch(() => {});
      for (const model of models) {
        for (const src of [model.cover.url, ...(model.photos ?? []).map(p => p.url)]) {
          if (src?.startsWith("blob:")) urls.add(src);
        }
      }
      if (!active) return release();
      if (sessionUserId() !== owner || persistedUserId() !== owner) return;
      setItems(models);
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; release(); };
  }, [owner]);

  return <main className="lm-page lm-col">
    <h1 className="lm-section-title">本机展柜草稿</h1>
    <p role="status">{error ? "暂时无法读取本机草稿，请联网后重试。" : !items ? "正在读取本机草稿…" :
      items.length ? "离线时可以继续编辑。联网核验账号后，再打开藏品确认提交。" :
      "没有可以离线打开的编辑草稿，请联网后查看展柜。"}</p>
    {items?.map(item => <Button key={item.id} variant="secondary" onClick={() => setEditing(item)}>
      编辑 {item.modelName}
    </Button>)}
    {editing && <AddItemSheet open ownerId={owner} editModel={editing} localOnly
      onClose={() => setEditing(undefined)} onAdded={() => {}} />}
  </main>;
}
