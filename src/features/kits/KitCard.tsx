"use client";

import ReviewImage from "@/components/ui/ReviewImage";
import { kitHref } from "@/lib/siteTags";
import type { Kit } from "@/lib/types";
import { listCover } from "@/lib/listCover";
import { useKitCover } from "./KitCovers";
import { kitArtSource } from "@/lib/kitArt";
import { releaseLabel, today } from "@/lib/kitWatch";
import Link from "next/link";
import { watchNearCover } from "./watchNearCover";
import { memo, useEffect, useRef, useState } from "react";
import { IconChevronRight } from "@/components/ui/Icons";
import { displayKitTitle } from "@/lib/kitText";

export const Card = memo(function Card({ kit, owned, quote, trend, dateOrder, priority = false, showRelease = true, label }: { label?: string; dateOrder?: boolean; trend?: boolean; quote?: string; priority?: boolean; showRelease?: boolean; kit: Kit; owned: boolean }) {
  const [broken, setBroken] = useState<string>();
  const preview = useKitCover(kit, true);
  const original = kit.imageUrl || kit.photos?.[0]?.url || preview?.image;
  const thumb = preview && original ? listCover(original) : original;
  const direct = preview?.thumbnail;
  const image = broken === original || broken === thumb ? original : direct && direct !== broken ? direct : thumb;
  const art = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = art.current;
    if (!node || !image || priority || near) return;
    return watchNearCover(node, () => setNear(true));
  }, [image, priority, near]);
  const source = kitArtSource(kit);
  const release = showRelease && kit.releaseDate ? releaseLabel(kit.releaseDate, today()) : "";
  return <article className="lm-library-card">
    <Link aria-label={label} prefetch={false} className="lm-library-open" href={kitHref(kit.id)}>
      {image && image !== broken ? <span ref={art} className="lm-library-art">
        {(priority || near) && <ReviewImage referrerPolicy="no-referrer" src={image} alt={displayKitTitle(kit)} decoding="async" fetchPriority={priority ? "high" : "auto"}
          width={112} height={112} onError={() => setBroken(image)} />}
        {preview?.mark && !kit.imageUrl && (priority || near) && <small className="lm-kit-mark">乐模</small>}
      </span> : <span className="lm-library-art lm-library-placeholder"><strong>{kit.brand}</strong>{kit.productNo || kit.scale || kit.productType}</span>}
      <span className="lm-library-copy">
        <strong>{displayKitTitle(kit)}</strong>
        <span>{[kit.brand,kit.productType,kit.grade !== "other" && kit.grade,kit.scale].filter(Boolean).join(" · ")}</span>
        {(kit.machineCode || kit.productNo && !kit.name.includes(kit.productNo)) && <small>{kit.machineCode || kit.productNo}</small>}
        {trend && <em className="lm-trend-tag"><svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path d="M1 11 6 5 10 8 15 2" stroke="currentColor" fill="none" strokeWidth="2" />
        </svg>热门趋势</em>}
        {quote && <b>{quote}</b>}
        {dateOrder ? <span>{kit.releaseDate ? "发售 · " + kit.releaseDate : "发售日期待定"}</span> : release && <small>{release}</small>}
        {!kit.imageUrl && preview ? <small>图源 · {preview.site}</small> :
          source && <small>{kit.imageUrl ? "图片署名" : "图源"} · {source.credit}</small>}
        {owned && <em>已入柜</em>}
      </span>
      <IconChevronRight size={16} />
    </Link>
  </article>;
});
