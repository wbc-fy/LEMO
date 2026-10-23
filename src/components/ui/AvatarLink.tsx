import type { CSSProperties } from "react";
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import type { CoverStyle } from "@/lib/types";

/**
 * 人物头像（可选链接）——「点一个人的头像进 TA 的主页」的**唯一实现处**。
 *
 * 为什么抽出来：同一个"有 handle 才成链、无 handle 退回不可点占位"的三元一度在
 * 4 个文件里各写一遍（帖子详情 / 评论楼层 / 展柜头 / 黑名单），三种写法；而 44px
 * 触控热区、圆形裁切、aria-label 文案这三件事**必须全站一致**，散着写就会漂。
 *
 * 三条硬约束（细则见 media.css 的 `.lm-avatar`）：
 * 1. **有 handle 才成链**：`post.authorHandle` 不入库、只在远程模式由 overlayAuthors
 *    回填，mock 帖与离线态拿不到——硬链出去就是 `/u/undefined` 坏链。
 * 2. **视觉尺寸不动，热区撑到 44**：项目 2026-10-21 的裁定（32px 的头像不放大，
 *    用 ::before 撑热区）。撑热区要求外层**不能** `overflow:hidden`（会把伸出盒外的
 *    部分裁掉），所以圆形裁切交给自带 overflow 的 `.lm-cover`。
 * 3. **成链就不许 aria-hidden**：aria-hidden 子树里不能有可聚焦元素（读屏跳过却又被
 *    Tab 到）。只有降级的占位分支保留 aria-hidden（纯装饰，身份由旁边的名字承载）。
 *
 * 刻意不加 "use client"：本组件无 hook，服务端组件（帖子详情页）与客户端组件
 * （评论/展柜/黑名单）都能直接用。
 */
interface AvatarLinkProps {
  /** 目标 handle；空/缺省 = 查无此人（mock 身份、已注销）→ 渲染不可点占位 */
  handle?: string | null;
  /** 名字，只用于 aria-label（"查看 X 的主页"，与 ChatPane 既有文案一致） */
  name?: string;
  cover?: CoverStyle | null;
  /** 视觉直径 px。热区由 CSS 自动撑到 ≥ --lemo-touch-min，已达标的不外扩 */
  size: number;
  /** emoji 字号 px。刻意必填：Cover 的默认值是 40，套进 32px 头像会撑破 */
  emojiSize: number;
}

export default function AvatarLink({ handle, name, cover, size, emojiSize }: AvatarLinkProps) {
  /* --avatar-size 是运行时值（每个落点尺寸不同），按守则允许走内联；
     圆形、热区、占位底色等静态规则全在 media.css 的 .lm-avatar */
  const style = { "--avatar-size": `${size}px` } as CSSProperties;
  const inner = <Cover cover={cover} height={size} emojiSize={emojiSize} />;
  if (!handle) {
    return (
      <span className="lm-avatar" style={style} aria-hidden>
        {inner}
      </span>
    );
  }
  return (
    <Link
      href={`/u/${handle}`}
      className="lm-avatar"
      style={style}
      aria-label={`查看 ${name ?? ""} 的主页`}
    >
      {inner}
    </Link>
  );
}
