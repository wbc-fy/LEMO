"use client";

/** LEMO 工具箱：确定性小工具，不依赖 AI 服务（模型限流时照常可用）。 */
import TopBar from "@/components/ui/TopBar";
import ColorConverter from "./ColorConverter";
import PaintRatioCalculator from "./PaintRatioCalculator";
import ScaleCalculator from "./ScaleCalculator";

export default function ToolboxView() {
  return (
    <>
      <TopBar />
      <div className="lm-page">
        <header className="lm-tool-head">
          <h1 className="lm-tool-head__title">LEMO 工具箱</h1>
          <p className="lm-tool-head__sub">拼装常用计算，离线也能用；小乐对话里也会调用同一套算法。</p>
        </header>
        <div className="lm-tool-grid">
          <ScaleCalculator />
          <PaintRatioCalculator />
          <ColorConverter />
        </div>
      </div>
    </>
  );
}