"use client";

import { useContext, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AgeContext } from "@/components/ui/MainShell";
import { IconChevronRight, IconShield } from "@/components/ui/Icons";

const AgeSheet = dynamic(() => import("./Youth").then(m => m.AgeSheet));

// 家庭时间管理由双方自愿开启，入口与注册、年龄声明分开。
export default function FamilyEntry() {
  const account = useContext(AgeContext);
  const [open, show] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!account || !["adult", "14-15", "16-17"].includes(account.view.band)) return null;
  return <>
    <button className="lm-list-item" type="button" ref={trigger} aria-haspopup="dialog" onClick={() => show(true)}>
      <IconShield size={19} />
      <span className="lm-list-item__main">家庭管理</span>
      <IconChevronRight size={16} />
    </button>
    {open && <AgeSheet key={account.id} {...account} initialStep="guardian" close={() => show(false)}
      restore={() => trigger.current?.focus({ preventScroll: true })} />}
  </>;
}
