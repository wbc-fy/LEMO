"use client";

import { IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/utils";

export default function ProfileShare({ label }: { label: string }) {
  const toast = useToast();
  const share = async () => {
    const copied = await copyText(window.location.href);
    toast.show(copied ? "链接已复制" : "复制失败，请从地址栏复制", copied ? "success" : "error");
  };
  return (
    <button type="button" className="lm-icon-btn" aria-label={label} onClick={() => void share()}>
      <IconShare size={20} />
    </button>
  );
}
