/**
 * 预拼装型号列表页（一级入口 2/4，路由 /build）
 * 列表页只加载摘要数据，不加载完整 3D 资源（规范 §01.1 轻量化）。
 * M0-c：改件并入本页「全部」分类（新主打排前），?cat=<品类>&lib=改件 深链按品类落到改件模块；
 * 目录取数与型号并行（flag 关闭时不请求，零回归）。
 * ISR 60s（2026-11-14 王睿报正式端首屏卡 2s 排查后拍 A 案）：2C2G 慢核上动态 RSC 每请求
 * 现渲染 0.3–0.5s，缓存后 TTFB 降到毫秒级；深链 ?cat&lib 改由 ModelList 挂载时读 URL
 * （searchParams 在服务端读会把整页钉成动态，ISR 不成立）。新型号/新改件最多迟 60s 可见。
 */
import TopBar from "@/components/ui/TopBar";
import ModelList from "@/features/build/ModelList";
import { getBuildModels, getModPartCatalog } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export const revalidate = 60;

export const metadata = { title: "3D 预拼装" };

export default async function BuildPage() {
  const [models, catalog] = await Promise.all([
    getBuildModels(),
    featureFlags.modPartsIndex ? getModPartCatalog() : Promise.resolve(null),
  ]);
  return (
    <>
      <TopBar />
      <div className="lm-page">
        <ModelList
          models={models}
          parts={catalog?.parts ?? []}
          kits={catalog?.kits ?? []}
        />
      </div>
    </>
  );
}
