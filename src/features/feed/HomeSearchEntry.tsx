"use client";

/**
 * 首页顶栏搜索入口（移动端）。
 *
 * 2026-12-05 指南 02：顶栏搜索统一进独立搜索页 `/search`——此前是唤出首页渠道条里的
 * 就地过滤输入框，导致「搜索」在首页与模块里各有一套行为。现在只做跳转，
 * 关键词、历史、分组结果都归搜索页管。
 *
 * 仅移动端渲染（桌面走顶栏居中搜索框，由 CSS `.lm-only-mobile` 隐藏）。
 */
import { useRouter } from "next/navigation";
import { IconSearch } from "@/components/ui/Icons";

export default function HomeSearchEntry() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="lm-icon-btn lm-only-mobile"
      aria-label="搜索"
      onClick={() => router.push("/search")}
      style={{ display: "inline-flex", alignItems: "center" }}
    >
      <IconSearch size={20} />
    </button>
  );
}
