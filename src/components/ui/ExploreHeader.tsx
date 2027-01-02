"use client";

import { pocketBuild } from "@/lib/pocketBuild";
import { preload } from "react-dom";
import { apiConfig } from "@/lib/config";
import { catalogPreload, catalogUrl } from "@/lib/kitCatalog";
import { useEffect, useRef } from "react";
import { conserveData } from "@/lib/experience";
import { useRouter } from "next/navigation";
import { lastPartsHref, rememberExplore } from "@/lib/explore";
import { IconSearch, IconSwap } from "./Icons";
import TopBar from "./TopBar";

interface Props {
  kits?: boolean;
  searchReady?: boolean;
  partsHref?: string;
  open?: boolean;
  toggle?: () => void;
}

export default function ExploreHeader({ kits = false, searchReady, partsHref = "/mod-parts", open, toggle }: Props) {
  const router = useRouter();
  const searchHref = kits ? "/search?tab=models" : "/search?tab=parts";
  const prefetched = useRef(false);
  // 首批卡片显示后再预取固定的搜索入口，不带搜索词，不预取每个商品的详情。
  useEffect(() => {
    if (!searchReady || prefetched.current || conserveData()) return;
    function warm() {
      if (document.hidden || conserveData()) return;
      prefetched.current = true;
      router.prefetch(searchHref);
    }
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(warm);
      return () => window.cancelIdleCallback(idle);
    }
    const timer = window.setTimeout(warm, 600);
    return () => window.clearTimeout(timer);
  }, [searchReady, searchHref, router]);
  const target = kits ? "改件" : "模型库";
  useEffect(() => {
    rememberExplore(kits, partsHref);
  }, [kits, partsHref]);

  return <TopBar hideGlobalSearch className="lm-explore-header">
    {toggle && <button type="button" className="lm-product-link" aria-expanded={open}
      aria-label={open ? "收起搜索" : "页内筛选改件"}
      onClick={toggle}>{open ? "收起" : "页内筛选"}</button>}
    {!pocketBuild && <button type="button" className="lm-explore-switch" aria-label={"切换到" + target}
      data-explore-channel={kits ? "previous" : "next"}
      onClick={() => {
        if (!kits && apiConfig.backend !== "mock") preload(catalogUrl, catalogPreload);
        router.replace(kits ? lastPartsHref() : "/kits");
      }}>
      <IconSwap size={17} />
      {target}
    </button>}
    <button type="button" className="lm-icon-btn" aria-label={kits ? "搜索模型" : "搜索改件"}
      onClick={() => router.push(searchHref)}>
      <IconSearch size={21} />
    </button>
  </TopBar>;
}
