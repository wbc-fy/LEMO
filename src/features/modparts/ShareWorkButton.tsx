"use client";

import { IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";

export default function ShareWorkButton({ title }: { title: string }) {
  const { show } = useToast();
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      show("已复制作品链接", "success");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      show("分享未完成，请从地址栏复制链接", "error");
    }
  }
  return (
    <button type="button" className="lm-icon-btn" aria-label="分享作品" onClick={() => void share()}>
      <IconShare size={22} aria-hidden />
    </button>
  );
}
