/**
 * 预拼装型号列表页（一级入口 2/4，路由 /build）
 * 列表页只加载摘要数据，不加载完整 3D 资源（规范 §01.1 轻量化）。
 * M0-c：改件并入本页「全部」分类（新主打排前），?cat=<品类>&lib=改件 深链按品类落到改件模块；
 * B3（11-23）：改件列表改客户端服务端分页取数（ModelList 内 listModPartsPage），
 * RSC 只直传型号摘要 + 机体小目录——全目录+全 users 富化不再进 ISR payload。
 * ISR 60s（2026-11-14 王睿报正式端首屏卡 2s 排查后拍 A 案）：2C2G 慢核上动态 RSC 每请求
 * 现渲染 0.3–0.5s，缓存后 TTFB 降到毫秒级；深链 ?cat&lib 改由 ModelList 挂载时读 URL
 * （searchParams 在服务端读会把整页钉成动态，ISR 不成立）。新型号最多迟 60s 可见；
 * 改件列表实时取数不受 ISR 延迟影响。
 */
import TopBar from "@/components/ui/TopBar";
import ModelList from "@/features/build/ModelList";
import { getBuildModels, getKits } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export const revalidate = 60;

export const metadata = { title: "3D 预拼装" };

export default async function BuildPage() {
  const [models, kits] = await Promise.all([
    getBuildModels(),
    featureFlags.modPartsIndex ? getKits() : Promise.resolve([]),
  ]);
  return (
    <>
      <TopBar />
      <div className="lm-page">
        <ModelList models={models} kits={kits} />
      </div>
    </>
  );
}
