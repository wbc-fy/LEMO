"use client";

/**
 * 改件条目页 3D 在线预览壳（M1-f 起；M2-a 起渲染核在 ModPartStage）。
 * 本壳只多一件事：ready 时出 meta 行（加工件/原始件 · CDN/签名直传 · 支架摆位）。
 */
import { useState } from "react";

import type { ModDisplayBody, ModPlacement } from "@/lib/types";
import ModPartStage, { type ModPartStageStatus } from "./ModPartStage";

export default function ModPartViewer({
  partId,
  placement,
  body,
}: {
  partId: string;
  placement?: ModPlacement;
  body?: ModDisplayBody | "";
}) {
  const [st, setSt] = useState<ModPartStageStatus>({ phase: "loading", link: null, msg: "" });
  return (
    <>
      <ModPartStage partId={partId} placement={placement} body={body} onStatus={setSt} />
      {st.phase === "ready" && st.link ? (
        <p className="lm-meta" style={{ marginTop: 8 }}>
          在线预览 · {st.link.kind === "processed" ? "加工件（DRACO 压缩）" : "原始件"} ·{" "}
          {st.link.via === "cdn_auth" ? "CDN 分发" : "签名直传"}
          {placement ? " · 摆位" : ""}
          {body && body !== "none" ? " · 形体参照" : ""}
        </p>
      ) : null}
    </>
  );
}
