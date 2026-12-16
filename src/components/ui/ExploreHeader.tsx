"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { lastPartsHref, rememberExplore } from "@/lib/explore";
import { IconClose, IconSearch } from "./Icons";
import TopBar from "./TopBar";

interface Props {
  kits?: boolean;
  kitId?: string;
  open: boolean;
  toggle: () => void;
}

export default function ExploreHeader({ kits = false, kitId = "", open, toggle }: Props) {
  const [parts, setParts] = useState("/mod-parts");
  useEffect(() => {
    rememberExplore(kits, kitId);
    setParts(lastPartsHref());
  }, [kits, kitId]);

  return <>
    <TopBar hideGlobalSearch>
      <button type="button" className="lm-icon-btn" aria-expanded={open}
        aria-label={open ? "收起搜索" : kits ? "搜索模型" : "搜索改件"}
        onClick={() => {
          window.scrollTo({ top: 0, behavior: "instant" });
          toggle();
        }}>
        {open ? <IconClose size={21} /> : <IconSearch size={21} />}
      </button>
    </TopBar>
    <nav aria-label="探索频道" className="lm-explore-tabs">
      <Link replace href={parts} data-explore-channel="previous" aria-current={!kits ? "page" : undefined}>改件</Link>
      <Link replace href="/kits" data-explore-channel="next" aria-current={kits ? "page" : undefined}>模型库</Link>
    </nav>
  </>;
}
