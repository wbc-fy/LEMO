"use client";

/**
 * 封面组件
 * 首版不依赖外部图片服务：以「渐变底色 + emoji」渲染封面，
 * 保证弱网/离线不破图（规范 §04.2 离线/弱网要求）。
 * 批次3④：CoverStyle.url 启用 —— 有真实照片时优先渲染 <img>（objectFit: cover，
 * .lm-cover 已 position:relative + overflow:hidden）；加载失败（服务器不可达/
 * 文件被删）onError 回落渐变+emoji 占位，不破图约定不变。
 * 转客户端组件仅为承载 onError 回落态；RSC 页面照常消费（客户端岛渲染）。
 */
import { useEffect, useState } from "react";
import type { CoverStyle } from "@/lib/types";
import { cn, gradientStyle } from "@/lib/utils";

type Ratio = "4-5" | "1-1" | "16-9" | "3-4";

interface CoverProps {
  cover?: CoverStyle | null;
  /** 宽高比：作品卡 4:5，藏品卡 1:1（规范 §04.1） */
  ratio?: Ratio;
  /** 自定义高度（如工作台内横幅），传入后忽略 ratio */
  height?: number | string;
  /** emoji 字号（px） */
  emojiSize?: number;
  className?: string;
  /** 圆角（默认不圆角，由外层卡片裁切） */
  rounded?: boolean;
}

export default function Cover({
  cover,
  ratio = "4-5",
  height,
  emojiSize = 40,
  className,
  rounded = false,
}: CoverProps) {
  const url = cover?.url;
  /* img 可用态：加载失败置 false 回落占位；url 变化（换记录）时重置重试 */
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => setImgOk(true), [url]);
  const showImg = Boolean(url) && imgOk;

  return (
    <div
      className={cn("lm-cover", !height && `lm-cover--${ratio}`, rounded && "lm-card", className)}
      style={{
        background: gradientStyle(cover?.gradient),
        ...(height ? { height: typeof height === "number" ? `${height}px` : height } : null),
        borderRadius: rounded ? "var(--lemo-radius-card)" : undefined,
      }}
      role="img"
      aria-label={
        showImg ? "封面图片" : cover?.emoji ? `封面 ${cover.emoji}` : "封面占位图"
      }
    >
      {showImg ? (
        /* 真实照片：绝对定位铺满容器（容器已 relative + hidden），alt 留空因容器带 aria-label */
        <img
          src={url}
          alt=""
          onError={() => setImgOk(false)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : cover?.emoji ? (
        <span className="lm-cover__emoji" style={{ fontSize: emojiSize }} aria-hidden>
          {cover.emoji}
        </span>
      ) : null}
    </div>
  );
}
