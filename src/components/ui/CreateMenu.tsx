"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { IconCabinet, IconChevronRight, IconFileText, IconPlus, IconWrench } from "./Icons";
import Sheet from "./Sheet";
import { requestCabinetAdd } from "@/lib/cabinetAddIntent";
import { featureFlags } from "@/lib/config";

const options = [
  { title: "发布笔记", href: "/publish", icon: IconFileText },
  ...(featureFlags.modPartsIndex && featureFlags.modPartsUpload
    ? [{ title: "发布改件作品", href: "/publish/mod-part", icon: IconWrench }]
    : []),
  { title: "添加藏品", href: "/cabinet#add", icon: IconCabinet },
];

export default function CreateMenu({ mobile = false }: { mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returningFocus = useRef(true);
  const pathname = usePathname();
  const router = useRouter();

  return (
    <>
      <button ref={trigger} type="button" className={mobile ? "lm-bottomnav__item" : "lm-topnav__publish"}
        aria-label="发布或上传" aria-haspopup="dialog" aria-expanded={open} onClick={() => {
          returningFocus.current = true;
          setOpen(true);
        }}>
        {mobile ? (
          <span className="lm-bottomnav__publish" aria-hidden><IconPlus size={20} strokeWidth={2.6} /></span>
        ) : (
          <><IconPlus size={16} aria-hidden /> 创作</>
        )}
      </button>
      <Sheet open={open} title="创作" onClose={() => setOpen(false)} onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (returningFocus.current) trigger.current?.focus();
      }}>
        <div className="lm-col">
          {options.map(({ title, href, icon: Icon }) => (
            <button type="button" className="lm-list-item" key={href} onClick={() => {
              returningFocus.current = false;
              setOpen(false);
              if (href === "/cabinet#add" && pathname === "/cabinet") {
                requestCabinetAdd();
              } else {
                router.push(href);
              }
            }}>
              <span className="lm-list-item__icon" aria-hidden><Icon size={20} /></span>
              <span className="lm-list-item__main">{title}</span>
              <IconChevronRight size={16} aria-hidden />
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
