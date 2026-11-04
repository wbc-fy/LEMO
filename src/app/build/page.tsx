/**
 * 预拼装型号列表页（一级入口 2/4，路由 /build）
 * 列表页只加载摘要数据，不加载完整 3D 资源（规范 §01.1 轻量化）。
 * M0-c：改件并入本页「全部」分类（新主打排前），?cat=<品类>&lib=改件 深链按品类落到改件模块；
 * 目录取数与型号并行（flag 关闭时不请求，零回归）。
 */
import TopBar from "@/components/ui/TopBar";
import ModelList from "@/features/build/ModelList";
import { getBuildModels, getModPartCatalog } from "@/lib/api";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "3D 预拼装" };

interface Props {
  searchParams: Promise<{ cat?: string; lib?: string }>;
}

export default async function BuildPage({ searchParams }: Props) {
  const sp = await searchParams;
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
          initialCat={sp.cat}
          initialLib={sp.lib}
        />
      </div>
    </>
  );
}
