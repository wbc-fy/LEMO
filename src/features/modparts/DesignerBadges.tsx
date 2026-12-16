"use client";

import { useEffect, useState } from "react";
import { pb } from "@/lib/pocketbase";
import styles from "./Honors.module.css";

export const titles = {
  certified: "认证设计师",
  original: "原创先锋",
  engineering: "结构匠人",
  painting: "涂装达人",
  mentor: "教程导师",
  community: "社区贡献者",
};
export type Honor = keyof typeof titles;
export const honors = Object.keys(titles) as Honor[];

export function Seal({ size = 16, certified = true }) {
  return <svg width={size} height={size} aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6 14 3 23l5-2 3 2 1-7 1 7 3-2 5 2-3-9Z" opacity=".55" />
    <path d="m12 0 3.5 2 4 1 1 4 1.5 3-2 3.5-1 3.5-4 .7-3 2-3-2-4-.7-1-3.5L2 10l1.5-3 1-4 4-1Z" />
    <path d={certified ? "m7.5 10 3 3 6-6" : "m12 5 1.6 3.4L17 10l-3.4 1.6L12 15l-1.6-3.4L7 10l3.4-1.6Z"}
      fill="none" stroke="var(--lemo-surface)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function Insignia({ code }: { code: Honor }) {
  return <span className={styles.badge} data-code={code}><Seal certified={code === "certified"} />{titles[code]}</span>;
}

export default function DesignerBadges({ owner, compact }: { owner: string; compact?: boolean }) {
  const [result, setResult] = useState<{owner: string; codes: string[]}>();
  useEffect(() => {
    if (!owner) return;
    let live = true;
    pb().send<{codes: string[]}>("/api/lemo/designer-honors", { method: "GET", query: { owner }, requestKey: null })
      .then(({codes}) => { if (live) setResult({owner, codes}); }).catch(() => {});
    return () => { live = false; };
  }, [owner]);
  const codes = honors.filter(code => result?.owner === owner && result.codes.includes(code));
  if (!codes.length) return null;
  return <div className={styles.badges}>{(compact ? codes.slice(0,1) : codes).map(code => <Insignia key={code} code={code} />)}</div>;
}
