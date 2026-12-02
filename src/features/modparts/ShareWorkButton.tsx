"use client";

/**
 * 分享按钮（改件详情页固定互动栏）：优先系统分享面板，桌面端回落复制链接。
 * 取消分享不算失败；真正失败给「请从地址栏复制链接」的兜底提示。
 */
import { IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";

export default function ShareWorkButton({ title, labeled = false }: { title: string; labeled?: boolean }) {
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
    <button
      type="button"
      className={labeled ? "lm-btn lm-btn--secondary" : "lm-icon-btn"}
      aria-label="分享作品"
      onClick={() => void share()}
    >
      <IconShare size={22} aria-hidden />
      {labeled ? "分享" : null}
    </button>
  );
}
