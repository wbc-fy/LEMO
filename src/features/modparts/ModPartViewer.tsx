"use client";

/**
 * 改件条目页 3D 在线预览壳（M1-f 起；M2-a 起渲染核在 ModPartStage）。
 * 本壳只多一件事：ready 时出底注行（加工件/原始件 · CDN/签名直传 · 摆位）。
 * 块面体系（11-16）：舞台灰底与左栏效果图同底，底注钉块底。
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { IconBuild, IconChevronRight } from "@/components/ui/Icons";

import type { ModDisplayBody, ModPlacement } from "@/lib/types";
import type { ModPartStageStatus } from "./ModPartStage";

const ModPartStage = dynamic(() => import("./ModPartStage"), {
  ssr: false,
  loading: () => <p className="lm-form-group" role="status">正在打开 3D 预览…</p>,
});

export default function ModPartViewer({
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
  const [st, setSt] = useState<ModPartStageStatus>({ phase: "loading", link: null, msg: "" });
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" aria-label="打开在线 3D 预览" className="lm-work__preview" onClick={() => setOpen(true)}>
        <IconBuild size={24} aria-hidden />
        <span className="lm-col">
          <strong>在线 3D 体验</strong>
          <span className="lm-meta">旋转查看模型细节</span>
        </span>
        <IconChevronRight size={18} aria-hidden />
      </button>
    );
  }
  return (
    <>
      <div className="lm-moddetail__stage">
        <ModPartStage partId={partId} placement={placement} body={body} poster={poster} onStatus={setSt} />
      </div>
      <p className="lm-moddetail__foot">
        {st.phase === "ready" && st.link ? (
          <>
            在线预览 · {st.link.kind === "processed" ? "加工件（DRACO 压缩）" : "原始件"} ·{" "}
            {st.link.via === "cdn_auth" ? "CDN 分发" : "签名直传"}
            {placement ? " · 摆位" : ""}
            {body && body !== "none" ? " · 虚拟模特" : ""}
          </>
        ) : (
          st.phase === "error" ? "预览未能打开" : "模型加载中…"
        )}
      </p>
    </>
  );
}
