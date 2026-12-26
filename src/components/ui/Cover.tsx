"use client";

/**
 * 封面组件
 * 首版不依赖外部图片服务：以「渐变底色 + 中心图形」渲染封面，
 * 保证弱网/离线不破图（规范 §04.2 离线/弱网要求）。
 * 2026-10-24：中心图形从系统 emoji 字体换成自绘线描（`coverArt.tsx` 按 emoji 语义键
 * 查 icons/art.tsx 的组件）。**数据里的 `cover.emoji` 字段照旧不动**——它现在只是
 * 一个语义键，生产行与本机副本都靠它取图，改名等于白走一遍 §四 11 站 + 迁移风险。
 * 批次3④：CoverStyle.url 启用 —— 有真实照片时优先渲染 <ReviewImage>（objectFit: cover，
 * .lm-cover 已 position:relative + overflow:hidden）；加载失败（服务器不可达/
 * 文件被删）onError 回落渐变+图形占位，不破图约定不变。
 * 批次13③：img 加 loading="lazy" + decoding="async"（渐变底天然就是加载期占位，
 * 只缺视口外延迟——列表 200 卡全量原图是「页面卡顿」根因之一）；+onClick 透传
 * （灯箱「查看原图」入口，有值时 cursor:zoom-in）。
 * 批次13④：+fit 变体（contain=详情大图完整显示，「图片显示不全」根治；默认
 * cover 裁切铺满，全部既有消费点零回归）。
 * 转客户端组件仅为承载 onError 回落态；RSC 页面照常消费（客户端岛渲染）。
 */
import ReviewImage from "@/components/ui/ReviewImage";
import { memo, useEffect, useState } from "react";
import type { CoverStyle } from "@/lib/types";
import { cn } from "@/lib/utils";
import { coverArt } from "./coverArt";

type Ratio = "4-5" | "4-3" | "1-1" | "16-9" | "3-4";

interface CoverProps {
  cover?: CoverStyle | null;
  /** 宽高比：作品卡 4:5，藏品卡 1:1（规范 §04.1） */
  ratio?: Ratio;
  /** 自定义高度（如工作台内横幅），传入后忽略 ratio */
  height?: number | string;
  /** 中心图形的盒边长（px）。原名 artSize，2026-10-24 图形换线描后改名，语义不变 */
  artSize?: number;
  className?: string;
  /** 圆角（默认不圆角，由外层卡片裁切） */
  rounded?: boolean;
  /** 图片适配（批次13④）：cover 裁切铺满（默认）/ contain 完整显示不裁 */
  fit?: "cover" | "contain";
  /** 限高自适应变体（批次14 贴吧式详情视图）：传入即解除固定比例——容器高度随图片
   *  内容（封顶 maxHeight，minHeight 防加载跳动），图片按原始比例完整显示不裁切，
   *  渐变底留作 letterbox/加载占位。默认路径（ratio+fit）不变，既有消费点零影响。 */
  maxHeight?: number | string;
  /** 批次14 图片切换提速：主视口图**不该 lazy**——它是当帧就要看见的内容，
   *  lazy 只会让浏览器把解码/下载排到交集之后。默认 false（列表卡保持 lazy 省流）。 */
  eager?: boolean;
  /** 点击回调（批次13③ 灯箱入口）；有值时 cursor:zoom-in */
  onClick?: () => void;
}

function Cover({
  cover,
  ratio = "4-5",
  height,
  artSize = 40,
  className,
  rounded = false,
  fit = "cover",
  maxHeight,
  eager = false,
  onClick,
}: CoverProps) {
  const url = cover?.url;
  /* img 可用态：加载失败置 false 回落占位；url 变化（换记录）时重置重试 */
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => setImgOk(true), [url]);
  useEffect(() => {
    if (imgOk || !url) return;
    const retry = () => setImgOk(true);
    window.addEventListener("online", retry, { once: true });
    return () => window.removeEventListener("online", retry);
  }, [imgOk, url]);
  const showImg = Boolean(url) && imgOk;
  // 照片正常展示时，无需逐卡解析占位图的颜色、亮度和图形。
  const placeholder = showImg ? null : coverArt(cover);
  /* 批次14 限高自适应变体：归一化 max-height 值（容器与 img 共用——img 不显式封顶
     会被 .lm-cover 的 overflow:hidden 裁切，反而违背「完整显示」语义） */
  const mh = maxHeight != null ? (typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight) : null;

  return (
    <div
      className={cn("lm-cover", !height && !mh && `lm-cover--${ratio}`, rounded && "lm-card", className)}
      style={{
        /* 有真实照片在显示 → **容器彻底透明**，letterbox 就是它所在父层的底色
           （详情页=白面板、卡片内=白卡、页面灰处=灰），不再自己拍一圈颜色；
           照片缺席或 onError 回落 → 同色系**淡染**底（coverArt 的 coverTint，
           13%~22% 透明度，页面底色从底下透上来），既保住破图兜底也不违和。
           连淡染都算不出来（缺色/脏值）时交回 media.css 的 .lm-cover 中性底 */
        background: showImg ? "transparent" : placeholder?.background,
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
        ...(onClick ? { cursor: "zoom-in" } : null),
      }}
      role="img"
      aria-label={showImg ? "封面图片" : "封面占位图"}
      data-lm-pressable={onClick ? "" : undefined}
      onClick={onClick}
    >
      {showImg ? (
        /* 真实照片：默认绝对定位铺满容器（容器已 relative + hidden），alt 留空因容器带 aria-label；
           lazy+async 批次13③（视口外不加载、解码不阻塞主线程）。
           批次14 限高变体：静态流内按原始比例自适应（max-width/max-height 双封顶，
           CSS 约束替换算法保比例），flex 居中；四周是容器中性底，不再是彩色占位渐变 */
        <ReviewImage
          src={url}
          alt=""
          loading={eager ? "eager" : "lazy"}
          {...(eager ? { fetchPriority: "high" as const } : {})}
          decoding="async"
          /* R-21 纵深防御：头像/封面图可能来自第三方直链，不向对方泄露站内 Referer。 */
          referrerPolicy="no-referrer"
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
                : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: fit,
                    objectPosition: fit === "cover" && cover?.focus ? `${cover.focus[0]}% ${cover.focus[1]}%` : undefined }
          }
        />
      ) : placeholder && cover?.emoji ? (
        /* 占位图形：按数据里的语义键查自绘线描（未知键回落 IconSpark，永不留空洞）。
           描边色按渐变亮度定，浅色底上转墨、深色底上留白，避免"图形看不见" */
        <placeholder.Art className="lm-cover__art" size={artSize} style={{ color: placeholder.ink }} />
      ) : null}
    </div>
  );
}

export default memo(Cover);
