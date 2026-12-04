import TopBar from "@/components/ui/TopBar";
import { SkeletonRows } from "@/components/ui/States";

/** 藏品详情首屏骨架（RSC 取数期间）；顶栏先出，避免加载时布局跳动 */
export default function Loading() {
  return (
    <>
      <TopBar title="藏品详情" showBack />
      <div className="lm-page lm-page--collectible lm-detail">
        <div className="lm-skel" style={{ aspectRatio: "1 / 1", borderRadius: "var(--lemo-radius-card)" }} aria-hidden />
        <SkeletonRows count={2} />
      </div>
    </>
  );
}
