"use client";

import { useCallback } from "react";
import TopBar from "@/components/ui/TopBar";
import { useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { SiteKitLinks } from "@/features/kits/SiteKitLinks";
import { siteKitDetail } from "@/lib/api/cabinet/modTags";
import { taggedModels } from "@/lib/api/tagHub";
import { tagHref } from "@/lib/siteTags";
import TagResults from "./TagResults";
import s from "./page.module.css";

// 服务端没有浏览器的双站凭据。只有授权目录确认后才查询展柜关系，不能拿裸 ID 读共享资料。
export default function SiteKit({ reference, index }: { reference:string; index:number }) {
  const load = useCallback(async () => {
    const detail = await siteKitDetail(reference);
    if (!detail) return null;
    const result = await taggedModels({ kind:"kit", value:reference }, index).catch(() => null);
    return { ...detail, result };
  }, [reference, index]);
  const detail = useSiteCatalog(load);
  const kit = detail?.kit;
  return <>
    <TopBar showBack title="本站型号" />
    <div className={"lm-page " + s.root}>
      {kit && detail ? <>
        <header className={s.heading}>
          <small>本站型号</small>
          <h1>{kit.title}</h1>
          <p className="lm-meta">{[kit.brand, kit.productNo, kit.productType, kit.grade, kit.scale].filter(Boolean).join(" · ")}</p>
        </header>
        <h2 className="lm-section-title">关联藏品</h2>
        <TagResults result={detail.result} index={index} base={tagHref("kit", reference)} kind="models" label="藏品" />
        <SiteKitLinks title="相关型号" items={detail.related} />
      </> : <p role="status" className={s.empty}>{detail === undefined ? "正在加载型号…" : "该型号暂不可查看"}</p>}
    </div>
  </>;
}

export function PartModels({ id, index }: { id:string; index:number }) {
  const load = useCallback(() => taggedModels({ kind:"part", value:id }, index), [id, index]);
  const result = useSiteCatalog(load);
  if (result === undefined) return <p className={s.empty}>正在加载藏品…</p>;
  if (!result) return <p className={s.empty}>暂不可查看关联藏品</p>;
  return <TagResults result={result} index={index} base={tagHref("part", id)} kind="models" label="藏品" />;
}
