"use client";

/**
 * 改件条目页 3D 在线预览壳（M1-f 起；M2-a 起渲染核在 ModPartStage）。
 * 底注展示加载状态与触摸操作提示。
 * 块面体系（11-16）：舞台灰底与左栏效果图同底，底注钉块底。
 */
import { useState } from "react";

import type { ModDisplayBody, ModPlacement } from "@/lib/types";
import ModPartStage, { type ModPartStageStatus } from "./ModPartStage";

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
  return (
    <>
      <div className="lm-moddetail__stage">
        <ModPartStage showHint={false} partId={partId} placement={placement} body={body} poster={poster} onStatus={setSt} />
      </div>
      <p className="lm-moddetail__foot">
        {st.phase === "ready" && st.link ? (
          <><span className="lm-modviewer__touch">单指旋转，双指平移或缩放</span>
            <span className="lm-modviewer__mouse">拖动旋转，滚轮缩放</span></>
        ) : (
          st.phase === "error" ? "预览未能打开" : "模型加载中…"
        )}
      </p>
    </>
  );
}
