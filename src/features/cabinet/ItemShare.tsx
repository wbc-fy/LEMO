"use client";

import { useContext, useEffect, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { getPublicOwnedModel } from "@/lib/api";
import type { OwnedModel } from "@/lib/types";
import { JournalContext } from "./JournalContext";
import { coverSource } from "./featured";
import { SharePanel } from "./SharePanel";

export default function ItemShare({ model, close }: { model: OwnedModel; close: () => void }) {
  const owner = useContext(JournalContext)?.owner;
  const handle = owner?.id === model.ownerId ? owner.handle : "";
  const [item, setItem] = useState<OwnedModel>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setItem(undefined);
    getPublicOwnedModel(model.ownerId, model.id).then(row => {
      if (!active) return;
      if (row && handle) setItem(row);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [model.ownerId, model.id, handle, retry]);

  return <Sheet open title="分享这件藏品" onClose={close}>
    {item ? <SharePanel item title={item.modelName} image={coverSource(item)}
      path={"/u/" + encodeURIComponent(handle) + "/collectibles/" + encodeURIComponent(item.id)} /> :
      <div className="lm-page">
        <p role="status">{failed ? "无法确认公开链接，请检查网络和藏品公开状态后重试" : "正在确认公开链接…"}</p>
        {failed && <button type="button" className="lm-btn lm-btn--secondary" onClick={() => setRetry(n => n + 1)}>重试</button>}
      </div>}
  </Sheet>;
}
