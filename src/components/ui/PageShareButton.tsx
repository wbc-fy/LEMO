"use client";

/**
 * 页面级分享（指南 11/12）：优先系统分享面板，桌面端回落复制当前链接。
 * 与改件详情的 ShareWorkButton 同款行为，但文案由调用方给（藏品/收藏集各自成立）。
 */
import { IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";

export default function PageShareButton({
  title,
  ariaLabel = "分享",
  labeled = true,
  successText = "链接已复制，快去分享吧",
  iconSize,
}: {
  title: string;
  ariaLabel?: string;
  labeled?: boolean;
  successText?: string;
  iconSize?: number;
}) {
  const { show } = useToast();

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      show(successText, "success");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      show("分享未完成，请从地址栏复制链接", "error");
    }
  }

  return (
    <button
      type="button"
      className={labeled ? "lm-btn lm-btn--secondary" : "lm-icon-btn"}
      aria-label={ariaLabel}
      onClick={() => void share()}
    >
      <IconShare size={iconSize ?? (labeled ? 15 : 22)} aria-hidden />
      {labeled ? "分享" : null}
    </button>
  );
}
