import TopBar from "@/components/ui/TopBar";
import { SkeletonRows } from "@/components/ui/States";

/** 官方主页首屏骨架（RSC 取数期间）；与页面同款顶栏，避免加载时顶部跳动 */
export default function Loading() {
  return (
    <>
      <TopBar title="官方主页" showBack />
      <div className="lm-page lm-official">
        <div className="lm-skel" style={{ aspectRatio: "16 / 9", borderRadius: "var(--lemo-radius-card)" }} aria-hidden />
        <SkeletonRows count={3} />
      </div>
    </>
  );
}
