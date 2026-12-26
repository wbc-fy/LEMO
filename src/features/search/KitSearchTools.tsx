"use client";

import Link from "next/link";
import { useState } from "react";
import type { KitHints } from "@/lib/kitDiscovery";

// 两个入口直接复用同一页的检索元数据，不额外请求推荐接口。
export function KitSearchTools({ keyword, hints, empty, literal, onPick, onLiteral, library }: {
  keyword: string; hints?: KitHints; empty: boolean; literal: boolean; library?: boolean;
  onPick: (word: string) => void; onLiteral: (enabled: boolean) => void;
}) {
  const [previous, setPrevious] = useState<{ next: string; base: string }>();
  const correction = hints?.correction;
  const base = correction || keyword;
  const undo = previous?.next === keyword ? previous.base : "";
  if (!keyword) return null;
  return <>
    {(correction || literal) && <div className="lm-kit-query-tools" role="status">
      {literal ? <button type="button" className="lm-product-link" onClick={() => onLiteral(false)}>恢复智能匹配</button> : <>
        <span>已按「{correction}」查找模型</span>
        <button type="button" className="lm-product-link" onClick={() => onLiteral(true)}>仍搜原词</button>
      </>}
    </div>}
    {(undo || !!hints?.filters.length) && <div className="lm-kit-query-tools" role="group" aria-label="模型快捷筛选">
      <span>筛选模型</span>
      {undo && <button className="lm-chip lm-chip--active" type="button" onClick={() => onPick(undo)}>撤销筛选 ×</button>}
      {hints?.filters.map(term => <button key={term} className="lm-chip" type="button" onClick={() => {
        const next = base + " " + term;
        setPrevious({ next, base: undo || base });
        onPick(next);
      }}>{term}</button>)}
    </div>}
    {(!!hints?.related.length || (empty && !library)) && <div className="lm-kit-query-tools" role="group" aria-label="模型相关搜索">
      {!!hints?.related.length && <span>相关搜索</span>}
      {hints?.related.map(term => <button key={term} className="lm-product-link" type="button" onClick={() => onPick(term)}>{term}</button>)}
      {empty && !library && <Link prefetch={false} className="lm-product-link" href={"/kits?request=" + encodeURIComponent(keyword.slice(0, 80))}>申请收录模型</Link>}
    </div>}
  </>;
}
