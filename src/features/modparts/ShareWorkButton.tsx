"use client";

import PageShareButton from "@/components/ui/PageShareButton";

export default function ShareWorkButton({ title, labeled = false }: { title: string; labeled?: boolean }) {
  return <PageShareButton title={title} ariaLabel="分享作品" labeled={labeled} iconSize={22} successText="已复制作品链接" />;
}
