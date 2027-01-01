"use client";

import Link from "next/link";
import { useCallback } from "react";
import { getModPartInstances, type ModPartInstance } from "@/lib/api/cabinet/modTags";
import { useCatalogState } from "@/features/kits/useSiteCatalog";

export function PartInstances({ instances }: { instances:ModPartInstance[] }) {
  return instances.length ? (
    <section className="lm-work__section">
      <h2 className="lm-section-title">玩家装机实例</h2>
      {instances.map((instance) => instance.ownerHandle ? (
        <Link key={instance.id} href={`/u/${encodeURIComponent(instance.ownerHandle)}/cabinet`} className="lm-list-item">
          <span className="lm-list-item__main lm-ellipsis-1">{instance.name}</span>
          <span className="lm-meta lm-ellipsis-1">{instance.ownerName || instance.ownerHandle} 的展柜</span>
        </Link>
      ) : <p key={instance.id} className="lm-muted">{instance.name}</p>)}
      <p className="lm-meta">来自玩家公开展柜的改件关联。</p>
    </section>
  ) : null;
}

export function PairedInstances({ id }: { id:string }) {
  const load = useCallback(() => getModPartInstances(id,true), [id]);
  const {value:instances,failed,retry} = useCatalogState(load);
  if (failed) return <p role="alert">玩家装机实例暂不可用 <button type="button" className="lm-product-link" onClick={retry}>重试</button></p>;
  return instances?.length ? <PartInstances instances={instances} /> : null;
}
