"use client";

/**
 * 全屏原图查看器（批次13③：「查看原图」——图片侦察结论⑦，全仓此前无灯箱先例）。
 * - Radix Dialog 全屏形态（deps 既有 ^1.3.1；**不复用 Sheet.tsx**——底部抽屉带
 *   title/滑入动画语义不匹配，图片侦察定案直接 Dialog.Root 干净）；
 * - src 一律喂**原图 url**（Post.photoFull / ModelPhoto.urlFull——列表与详情消费的
 *   是 640x0/1080x0 thumb 档，灯箱是全站唯一原图出口，「查看原图」语义本体）；
 * - 多图左右切换（按钮 + ArrowLeft/Right 键盘；计数 n/N）；Esc/遮罩空白/关闭钮退出
 *   （img 上的点击不关闭——多图切换防误触）；
 * - 层序 lightbox.css 头注释：Sheet(90/91) < 本组件(95/96) < Toast(100)，
 *   可从 ModelDetailSheet 抽屉之上打开（Radix 模态栈 Esc 只关最顶层）。
 */
import * as Dialog from "@radix-ui/react-dialog";
import { IconChevronLeft, IconChevronRight, IconClose } from "@/components/ui/Icons";

interface LightboxProps {
  open: boolean;
  onClose: () => void;
  /** 原图 url 列表（单图传 1 元素数组；空数组/空串 = 不渲染） */
  images: string[];
  /** 当前索引（受控；多图切换由调用方持有，与详情主图共享索引） */
  index: number;
  onIndexChange?: (next: number) => void;
  /** 图片替代文本（默认「原图」） */
  alt?: string;
}

export default function Lightbox({ open, onClose, images, index, onIndexChange, alt }: LightboxProps) {
  const safe = images.filter((u) => Boolean(u));
  const multi = safe.length > 1;
  const cur = safe[Math.min(Math.max(index, 0), safe.length - 1)] ?? "";
  const step = (delta: number) => {
    if (!multi || !onIndexChange || !safe.length) return;
    onIndexChange((index + delta + safe.length) % safe.length);
  };
  return (
    <Dialog.Root open={open && Boolean(cur)} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="lm-lightbox-mask" />
        <Dialog.Content
          className="lm-lightbox-content"
          onClick={(e) => {
            // 点击空白区域关闭（img/按钮上的点击不冒泡到此判断——target 是它们自己）
            if (e.target === e.currentTarget) onClose();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
            if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
          }}
        >
          <Dialog.Title className="lm-sr-only">查看原图</Dialog.Title>
          <Dialog.Description className="lm-sr-only">
            全屏图片查看器：Escape 关闭{multi ? "，左右方向键切换图片" : ""}
          </Dialog.Description>
          {cur ? (
            // eslint-disable-next-line @next/next/no-img-element -- 原图直出即本组件语义（next/image 全仓不用的既有裁决，Cover.tsx 头注释同款）
            <img className="lm-lightbox-img" src={cur} alt={alt ?? "原图"} decoding="async" />
          ) : null}
          {multi ? (
            <>
              <button type="button" className="lm-lightbox-nav lm-lightbox-nav--prev" aria-label="上一张图" onClick={() => step(-1)}>
                <IconChevronLeft size={22} strokeWidth={2} />
              </button>
              <button type="button" className="lm-lightbox-nav lm-lightbox-nav--next" aria-label="下一张图" onClick={() => step(1)}>
                <IconChevronRight size={22} strokeWidth={2} />
              </button>
              <span className="lm-lightbox-count" aria-hidden>
                {Math.min(Math.max(index, 0), safe.length - 1) + 1} / {safe.length}
              </span>
            </>
          ) : null}
          <Dialog.Close asChild>
            <button type="button" className="lm-lightbox-close" aria-label="关闭原图查看器">
              <IconClose size={20} strokeWidth={2} />
            </button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
