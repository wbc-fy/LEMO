"use client";

/**
 * 主图右上角「查看原图」（批次14 图片体验整改）。
 *
 * 为什么要有这个显式入口：灯箱（`Lightbox`）是全仓唯一的原图出口，此前只能靠"点整张
 * 图"发现；用户看不到"原图在这"，于是以为详情页那张模糊的大图就是全部（而详情页
 * 默认吃的是 1080x0 展示档——这是省流设计，不是缺陷）。摆一个角标把话说清之后，
 * 「默认压缩、按需原图」这个三档纪律才真的成立。
 *
 * 只做展示与回调：`stopPropagation` 保证点角标不会二次触发整图的 onClick；
 * 44×44 热区是守则硬下限（照片上的浮层按钮同样不许缩成 24px）。
 */
import { IconSearch } from "./Icons";

interface PhotoOriginalActionProps {
  /** 打开原图灯箱（调用方持有 Lightbox 状态） */
  onOpen: () => void;
  /** 无障碍名（默认「查看原图」；多图时可带上第几张） */
  label?: string;
  textOnly?: boolean;
}

export default function PhotoOriginalAction({
  onOpen,
  label = "查看原图",
  textOnly = false,
}: PhotoOriginalActionProps) {
  return (
    <button
      type="button"
      className="lm-photo-zoom"
      aria-label={label}
      title={textOnly ? undefined : label}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      {!textOnly && <IconSearch size={15} strokeWidth={2} />}
      <span>原图</span>
    </button>
  );
}
