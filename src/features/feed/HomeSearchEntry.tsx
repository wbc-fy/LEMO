"use client";

/**
 * 首页顶栏搜索入口（2026-12-01 用户令：搜索从渠道条右上角移到顶栏原 ✉ 位置）。
 *
 * 为什么只派事件、不自己持输入框：关键词与搜索框状态都在 HomeTabs（三个面板共享
 * 同一份 keyword）。渠道条首屏是隐藏的（往下滑才拉出），所以点击这里要做两件事：
 * 把渠道条唤出 + 展开它的搜索输入框，都交给 HomeTabs 处理。
 *
 * 仅移动端渲染（桌面走顶栏居中搜索框，由 CSS `.lm-only-mobile` 隐藏）。
 */
import { IconSearch } from "@/components/ui/Icons";
import { HOME_SEARCH_EVENT } from "@/lib/config";

export default function HomeSearchEntry() {
  return (
    <button
      type="button"
      className="lm-icon-btn lm-only-mobile"
      aria-label="搜索"
      onClick={() => {
        window.dispatchEvent(new Event(HOME_SEARCH_EVENT));
      }}
      style={{ display: "inline-flex", alignItems: "center" }}
    >
      <IconSearch size={20} />
    </button>
  );
}
