"use client";

/** B3 异常态收口：404 提供「返回来源」（history.back）+ 首页入口双出口。 */
export default function BackButton() {
  return (
    <button
      type="button"
      className="lm-btn lm-btn--soft"
      onClick={() => {
        if (window.history.length > 1) window.history.back();
        else window.location.href = "/";
      }}
    >
      返回上一页
    </button>
  );
}
