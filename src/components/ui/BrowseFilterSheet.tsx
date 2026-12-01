"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { IconChevronRight } from "./Icons";
import Sheet from "./Sheet";

export default function BrowseFilterSheet({ label, options }: {
  label: string;
  options: { label: string; href: string; selected: boolean }[];
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={trigger} type="button" className="lm-btn lm-btn--soft lm-v31-filter-trigger"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {label}<IconChevronRight size={16} aria-hidden />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="改件分类" swipeToClose className="lm-v31-filter-sheet"
        onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
        <nav aria-label="改件分类" className="lm-v31-filter-sheet__choices">
          {options.map((item) => <Link key={item.label} href={item.href} aria-current={item.selected ? "page" : undefined}
            className={`lm-chip${item.selected ? " lm-chip--active" : ""}`} onClick={() => setOpen(false)}>{item.label}</Link>)}
        </nav>
      </Sheet>
    </>
  );
}
