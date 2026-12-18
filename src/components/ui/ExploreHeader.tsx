"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { lastPartsHref, rememberExplore } from "@/lib/explore";
import { IconSearch, IconSwap } from "./Icons";
import TopBar from "./TopBar";

interface Props {
  kits?: boolean;
  partsHref?: string;
  open: boolean;
  toggle: () => void;
}

export default function ExploreHeader({ kits = false, partsHref = "/mod-parts", open, toggle }: Props) {
  const router = useRouter();
  const target = kits ? "改件" : "模型库";
  useEffect(() => {
    rememberExplore(kits, partsHref);
  }, [kits, partsHref]);

  return <TopBar hideGlobalSearch className="lm-explore-header">
    <button type="button" className="lm-product-link" aria-expanded={open}
      aria-label={open ? "收起搜索" : kits ? "页内筛选模型" : "页内筛选改件"}
      onClick={toggle}>{open ? "收起" : "页内筛选"}</button>
    <button type="button" className="lm-explore-switch" aria-label={"切换到" + target}
      data-explore-channel={kits ? "previous" : "next"}
      onClick={() => router.replace(kits ? lastPartsHref() : "/kits")}>
      <IconSwap size={17} />
      {target}
    </button>
    <button type="button" className="lm-icon-btn" aria-label={kits ? "搜索模型" : "搜索改件"}
      onClick={() => router.push(kits ? "/search?tab=models" : "/search?tab=parts")}>
      <IconSearch size={21} />
    </button>
  </TopBar>;
}
