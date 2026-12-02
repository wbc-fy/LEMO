"use client";

/**
 * 在线 3D 体验入口（概念图 05：一行「图标 + 标题 + 副标题 + ›」，点了才加载）。
 *
 * 按需加载：ModPartViewer（three.js 一整包）用 next/dynamic 动态引入，
 * 没点开就完全不进这个页面的首屏 chunk——指南 05「3D 体验入口按需加载」。
 * 展开后同页展示，不跳路由（返回时图集序号不丢）。
 */
import dynamic from "next/dynamic";
import { IconBuild, IconChevronRight } from "@/components/ui/Icons";
import { useState } from "react";
import type { ModDisplayBody, ModPlacement } from "@/lib/types";

const ModPartViewer = dynamic(() => import("@/features/modparts/ModPartViewer"), {
  ssr: false,
  loading: () => <p className="lm-meta">3D 预览加载中…</p>,
});

export default function Part3DEntry({
  partId,
  placement,
  body,
  poster,
}: {
  partId: string;
  placement?: ModPlacement;
  body?: ModDisplayBody | "";
  poster?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="lm-work__section" aria-label="在线 3D 体验">
      <button
        type="button"
        className="lm-work__entry"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="lm-work__entry-icon" aria-hidden><IconBuild size={20} strokeWidth={1.7} /></span>
        <span className="lm-work__entry-main">
          <span className="lm-work__entry-title">在线 3D 体验</span>
          <span className="lm-meta">自由旋转，查看零件细节</span>
        </span>
        <IconChevronRight size={16} aria-hidden />
      </button>
      {open ? (
        <div className="lm-work__viewer">
          <ModPartViewer
            partId={partId}
            placement={placement}
            body={body}
            poster={poster}
          />
        </div>
      ) : null}
    </section>
  );
}
