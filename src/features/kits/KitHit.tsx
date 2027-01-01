"use client";

import { useState } from "react";
import Link from "next/link";
import ReviewImage from "@/components/ui/ReviewImage";
import { kitHref } from "@/lib/siteTags";
import { useKitCover } from "@/features/kits/KitCovers";
import { listCover } from "@/lib/listCover";
import type { Kit } from "@/lib/types";
import { displayKitTitle } from "@/lib/kitText";

export function KitHit({ kit, priority, detail }: { kit: Kit; priority: boolean; detail?: string }) {
  const preview = useKitCover(kit);
  const original = kit.imageUrl || kit.photos?.[0]?.url || preview?.image;
  const [failed, setFailed] = useState<string>();
  const thumb = original && listCover(original);
  const src = failed === thumb ? original : thumb;
  const title = displayKitTitle(kit);
  const credit = kit.photoCredit || preview?.site;
  return <Link prefetch={false} href={kitHref(kit.id)}>
    <span className="lm-search-page__kit-art">
      {src && src !== failed ? <ReviewImage alt="" width={88} height={88} src={src}
        loading={priority ? "eager" : "lazy"} decoding="async" onError={() => setFailed(src)} />
        : kit.brand || "暂无图片"}
    </span>
    <div>
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
      <span>{[kit.brand, kit.grade !== "other" && kit.grade, kit.scale, kit.version,
        kit.productNo && `品番 ${kit.productNo}`].filter(Boolean).join(" · ")}</span>
      {credit && <span>图源 · {credit}</span>}
    </div>
  </Link>;
}
