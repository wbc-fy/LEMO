"use client";

/**
 * 封面组件
 * 首版不依赖外部图片服务：以「渐变底色 + emoji」渲染封面，
 * 保证弱网/离线不破图（规范 §04.2 离线/弱网要求）。
 * 批次3④：CoverStyle.url 启用 —— 有真实照片时优先渲染 <img>（objectFit: cover，
 * .lm-cover 已 position:relative + overflow:hidden）；加载失败（服务器不可达/
 * 文件被删）onError 回落渐变+emoji 占位，不破图约定不变。
 * 批次13③：img 加 loading="lazy" + decoding="async"（渐变底天然就是加载期占位，
 * 只缺视口外延迟——列表 200 卡全量原图是「页面卡顿」根因之一）；+onClick 透传
 * （灯箱「查看原图」入口，有值时 cursor:zoom-in）。
 * 批次13④：+fit 变体（contain=详情大图完整显示，「图片显示不全」根治；默认
 * cover 裁切铺满，全部既有消费点零回归）。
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
  /** 图片适配（批次13④）：cover 裁切铺满（默认）/ contain 完整显示不裁 */
  fit?: "cover" | "contain";
  /** 限高自适应变体（批次14 贴吧式详情视图）：传入即解除固定比例——容器高度随图片
   *  内容（封顶 maxHeight，minHeight 防加载跳动），图片按原始比例完整显示不裁切，
   *  渐变底留作 letterbox/加载占位。默认路径（ratio+fit）不变，既有消费点零影响。 */
  maxHeight?: number | string;
  /** 点击回调（批次13③ 灯箱入口）；有值时 cursor:zoom-in */
  onClick?: () => void;
}

export default function Cover({
  cover,
  ratio = "4-5",
  height,
  emojiSize = 40,
  className,
  rounded = false,
  fit = "cover",
  maxHeight,
  onClick,
}: CoverProps) {
  const url = cover?.url;
  /* img 可用态：加载失败置 false 回落占位；url 变化（换记录）时重置重试 */
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => setImgOk(true), [url]);
  const showImg = Boolean(url) && imgOk;
  /* 批次14 限高自适应变体：归一化 max-height 值（容器与 img 共用——img 不显式封顶
     会被 .lm-cover 的 overflow:hidden 裁切，反而违背「完整显示」语义） */
  const mh = maxHeight != null ? (typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight) : null;

  return (
    <div
      className={cn("lm-cover", !height && !mh && `lm-cover--${ratio}`, rounded && "lm-card", className)}
      style={{
        background: gradientStyle(cover?.gradient),
        ...(height ? { height: typeof height === "number" ? `${height}px` : height } : null),
        ...(mh
          ? {
              height: "auto",
              maxHeight: mh,
              minHeight: 120,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }
          : null),
        borderRadius: rounded ? "var(--lemo-radius-card)" : undefined,
        ...(onClick ? { cursor: "zoom-in" } : null),
      }}
      role="img"
      aria-label={
        showImg ? "封面图片" : cover?.emoji ? `封面 ${cover.emoji}` : "封面占位图"
      }
      onClick={onClick}
    >
      {showImg ? (
        /* 真实照片：默认绝对定位铺满容器（容器已 relative + hidden），alt 留空因容器带 aria-label；
           lazy+async 批次13③（视口外不加载、解码不阻塞主线程）。
           批次14 限高变体：静态流内按原始比例自适应（max-width/max-height 双封顶，
           CSS 约束替换算法保比例），flex 居中 + 渐变底 letterbox */
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgOk(false)}
          style={
            mh
              ? {
                  display: "block",
                  width: "auto",
                  height: "auto",
                  maxWidth: "100%",
                  maxHeight: mh,
                  margin: "0 auto",
                  objectFit: "contain",
                }
              : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: fit }
          }
        />
      ) : cover?.emoji ? (
        <span className="lm-cover__emoji" style={{ fontSize: emojiSize }} aria-hidden>
          {cover.emoji}
        </span>
      ) : null}
    </div>
  );
}
