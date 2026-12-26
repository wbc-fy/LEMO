"use client";

import { useBackLayer } from "@/components/ui/useBackLayer";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { IconClose, IconMegaphone } from "@/components/ui/Icons";
import type { Announcement } from "@/lib/types";

export default function AnnouncementDialog({ announcement }: { announcement: Announcement }) {
  const [open, setOpen] = useState(false);

  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    // 沿用旧横幅的关闭记录。首次展示即记住，直接刷新也不会重复弹出。
    const key = `lemo.announcement.dismissed:${announcement.id}`;
    try {
      if (localStorage.getItem(key) === "1") return;
      localStorage.setItem(key, "1");
    } catch {
      // 浏览器禁用存储时仍可阅读和关闭本次公告。
    }
    setOpen(true);
  }, [announcement.id]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="lm-sheet-mask" />
        <Dialog.Content className="lm-announce">
          <div className="lm-announce__header">
            <IconMegaphone size={18} aria-hidden />
            站点公告
            <Dialog.Close className="lm-icon-btn" aria-label="关闭公告">
              <IconClose size={18} />
            </Dialog.Close>
          </div>
          <div className="lm-announce__content">
            <Dialog.Title>{announcement.title}</Dialog.Title>
            <Dialog.Description>{announcement.body}</Dialog.Description>
          </div>
          <Dialog.Close className="lm-btn lm-btn--primary lm-btn--block">我知道了</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
