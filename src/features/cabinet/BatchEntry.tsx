"use client";

import { useContext, useState } from "react";
import { IconBook, IconChevronRight } from "@/components/ui/Icons";
import { JournalContext } from "./JournalContext";
import { LibrarySection } from "./Series";
import s from "./journal.module.css";

export function BatchEntry({ close }: { close: () => void }) {
  const c = useContext(JournalContext),
    [open, show] = useState(false);
  if (!c?.own || !c.ready) return null;
  return (
    <>
      <button className={s.line} onClick={() => show(true)}>
        <IconBook size={18} />
        资料库与批量入柜
        <IconChevronRight size={16} />
      </button>
      {open && (
        <LibrarySection
          batch
          close={() => {
            show(false);
            close();
          }}
          cancel={() => show(false)}
        />
      )}
    </>
  );
}
