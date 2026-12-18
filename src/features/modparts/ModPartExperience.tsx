"use client";

import { useBackLayer } from "@/components/ui/useBackLayer";

/**
 * M2-a 改件体验浮层（/build 列表页内全屏）：支架摆位形态进预拼装的产品面。
 *   - 进入即记 experience_open；停留 ≥3s 或一次旋转/平移/缩放 = experience（完成口径
 *     王睿 11-12 拍）；完成率 = experience 人次 / experience_open 人次（PLAN §6）。
 *     信标 fire-and-forget + keepalive，关浮层导航走了也发得出。
 *   - 同一次打开只记一次完成（done ref）：交互与计时谁先到都只发一发。
 *   - 全屏浮层 z-index 80：压底导/顶栏（30–50）、让 toast/灯箱（90+）——层级注释见 css。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { IconClose } from "@/components/ui/Icons";
import { reportModEvent } from "@/lib/api/modparts";
import type { ModPart } from "@/lib/types";
import ModPartStage, { type ModPartStageStatus } from "./ModPartStage";
import { DEFAULT_PLACEMENT } from "./placement";

export default function ModPartExperience({ part, onClose }: { part: ModPart; onClose: () => void }) {
  const [st, setSt] = useState<ModPartStageStatus>({ phase: "loading", link: null, msg: "" });
  useBackLayer(true, onClose);
  const done = useRef(false);

  const complete = () => {
    if (done.current) return;
    done.current = true;
    reportModEvent(part.id, "experience");
  };

  useEffect(() => {
    reportModEvent(part.id, "experience_open");
    const t = setTimeout(complete, 3000);
    return () => clearTimeout(t);
    // complete 只依赖 done ref 与 part.id，闭包稳定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part.id]);

  return (
    <div className="lm-modexp" role="dialog" aria-modal="true" aria-label={`改件体验：${part.title}`}>
      <header className="lm-row lm-row--between" style={{ gap: 8 }}>
        <h2 style={{ fontSize: "var(--lemo-fs-title)", fontWeight: 700, margin: 0 }} className="lm-ellipsis-1">
          {part.title}
        </h2>
        <span className="lm-row" style={{ gap: 8 }}>
          <Link replace href={`/mod-parts/${part.id}`} className="lm-chip">
            看条目
          </Link>
          <button type="button" className="lm-icon-btn" aria-label="关闭体验" onClick={onClose}>
            <IconClose size={20} strokeWidth={2} />
          </button>
        </span>
      </header>
      {/* 体验 = 摆位形态 + 可选虚拟模特：设计师没摆过位也给默认环高摆位 */}
      <ModPartStage
        partId={part.id}
        placement={part.placement ?? DEFAULT_PLACEMENT}
        body={part.displayBody}
        poster={part.effectPhotos[0]?.url}
        className="lm-modexp__view"
        onStatus={setSt}
        onInteract={complete}
      />
      <p className="lm-meta" style={{ margin: 0 }}>
        {part.authorName || "设计师"} 的摆位
        {st.phase === "ready" && st.link ? ` · ${st.link.kind === "processed" ? "加工件" : "原始件"}` : ""}
      </p>
    </div>
  );
}
