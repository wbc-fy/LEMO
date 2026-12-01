"use client";

import { IconChevronLeft } from "./Icons";

/** B3 异常态收口：404 提供「返回来源」（history.back）+ 首页入口双出口。 */
export default function BackButton({ compact = false }: { compact?: boolean }) {
  return (
    <button
      type="button"
      className={compact ? "lm-icon-btn lm-browse__back" : "lm-btn lm-btn--soft"}
      aria-label={compact ? "返回上一页" : undefined}
      onClick={() => {
        if (window.history.length > 1) window.history.back();
        else window.location.href = "/";
      }}
    >
      {compact ? <IconChevronLeft size={22} aria-hidden /> : "返回上一页"}
    </button>
  );
}
