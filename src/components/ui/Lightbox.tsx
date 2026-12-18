"use client";

/**
 * 全屏原图查看器（批次13③创建；批次14 引擎换 yet-another-react-lightbox v3.32）。
 * - 对外 props 接口不变（open/onClose/images/index/onIndexChange/alt），消费方
 *   PostGallery / ModelDetailSheet 零改动；
 * - 引擎 = YARL（npm peerDeps 显式含 React ^19）：触摸滑动切换 / 双击·捏合·滚轮缩放 /
 *   下拉关闭 / 计数插件——贴吧式看图；旧自研版（Radix Dialog + 裸 img）只有按钮+键盘、
 *   无缩放无滑动，是「手机上看不全也看不清」的放大器；
 * - 外壳仍 Radix Dialog（**不是装饰**）：叠在 Sheet（ModelDetailSheet）之上时 Radix
 *   焦点栈原生 pause 抽屉的 FocusScope——焦点/Esc/滚动锁语义与旧版一致；YARL 经
 *   portal.root 挂进 Dialog Content 内部（逃出 Radix 焦点_scope_ 会被抽屉 document 级
 *   focusin 监听抢回焦点 → 键盘/Esc 全失效且 Esc 误关抽屉，代码核实过的根因）；
 * - src 一律喂**原图 url**（Post.photoFull / ModelPhoto.urlFull——「查看原图」语义本体，
 *   灯箱是全站唯一原图出口，doctrine 不变）；
 * - 层序 lightbox.css 头注释：Sheet(90/91) < 本组件(95/96) < Toast(100)。YARL 的
 *   .yarl__portal 虽 position:fixed + 默认 z-index 9999，但挂在 Content(z96) 内被其
 *   堆叠上下文 confine，不会真压 Toast；
 * - 单图隐藏左右箭头（render buttonPrev/buttonNext → null）；多图无限循环
 *   （carousel.finite 默认 false，与旧版取模循环同语义）。
 */
import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect, useRef, useState } from "react";
import YarlLightbox from "yet-another-react-lightbox";
import Counter from "yet-another-react-lightbox/plugins/counter";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/counter.css";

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

// 安卓 WebView 的系统返回走 history。大图复用详情地址，只占一层，换图、缩放不追加记录。
function useLightboxBack(shown: boolean, onClose: () => void) {
  const close = useRef(onClose);
  const entry = useRef<{ url: string; key: string; closing: boolean } | null>(null);
  useLayoutEffect(() => { close.current = onClose; }, [onClose]);

  useLayoutEffect(() => {
    if (!shown) return;
    const url = location.href;
    const key = history.state?.lemoLightbox ?? String(performance.now());
    if (!history.state?.lemoLightbox) {
      try {
        // 保留 Next 路由树和页面自己的返回位置，不把图片地址写入历史。
        history.pushState({ ...history.state, lemoLightbox: key }, "");
      } catch {
        // WebView 拒绝写历史时仍允许用户直接关闭图片。
        return;
      }
    }
    const current = { url, key, closing: false };
    entry.current = current;
    function pop() {
      if (history.state?.lemoLightbox === key) return;
      entry.current = null;
      if (location.href === url) close.current();
    }
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      if (entry.current === current) entry.current = null;
    };
  }, [shown]);

  // 关闭按钮、下拉和 Esc 都消费同一条记录。两个关闭事件同时到达也只退一次。
  return () => {
    const current = entry.current;
    if (!current || current.url !== location.href || history.state?.lemoLightbox !== current.key) {
      close.current();
    } else if (!current.closing) {
      current.closing = true;
      history.back();
    }
  };
}

export default function Lightbox({ open, onClose, images, index, onIndexChange, alt }: LightboxProps) {
  const safe = images.filter((u) => Boolean(u));
  const multi = safe.length > 1;
  const cur = safe[Math.min(Math.max(index, 0), safe.length - 1)] ?? "";
  const shown = open && Boolean(cur);
  const dismiss = useLightboxBack(shown, onClose);
  /* YARL portal 挂载点 = Radix Content 内的 div（焦点留在 Radix scope 内，见头注释）。
     挂载点走 **callback ref → state**：Radix Portal 内容异步落 DOM，useRef+effect 的
     「第二帧再读 .current」在生产构建实测不触发重渲（灯箱永远空壳，批次14 CDP 抓到的
     实锤）；callback ref 在 commit 时 setState，节点一落就必然重渲挂 YARL */
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  return (
    <Dialog.Root open={shown} onOpenChange={(next) => { if (!next) dismiss(); }}>
      <Dialog.Portal>
        <Dialog.Content className="lm-lightbox-content">
          <Dialog.Title className="lm-sr-only">查看原图</Dialog.Title>
          <Dialog.Description className="lm-sr-only">
            全屏图片查看器：Escape 或点击空白关闭{multi ? "，左右滑动或方向键切换图片，双击缩放" : "，双击缩放"}
          </Dialog.Description>
          <div ref={setBox} />
          {shown && box ? (
            <YarlLightbox
              open
              close={dismiss}
              slides={safe.map((src) => ({ src, alt: alt ?? "原图" }))}
              index={Math.min(Math.max(index, 0), safe.length - 1)}
              on={{ view: ({ index: next }) => onIndexChange?.(next) }}
              plugins={[Zoom, Counter]}
              controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
              render={multi ? undefined : { buttonPrev: () => null, buttonNext: () => null }}
              labels={{
                Close: "关闭",
                Previous: "上一张",
                Next: "下一张",
                "Zoom in": "放大",
                "Zoom out": "缩小",
                "{index} of {total}": "{index} / {total}",
              }}
              portal={{ root: box }}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
