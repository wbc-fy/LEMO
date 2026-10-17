/**
 * 预拼装型号列表页（一级入口 2/4，路由 /build）
 * 列表页只加载摘要数据，不加载完整 3D 资源（规范 §01.1 轻量化）。
 */
import TopBar from "@/components/ui/TopBar";
import ModelList from "@/features/build/ModelList";
import { getBuildModels } from "@/lib/api";

export const metadata = { title: "3D 预拼装" };

export default async function BuildPage() {
  const models = await getBuildModels();
  return (
    <>
      <TopBar title="3D 预拼装 · Build Lab" />
      <div className="lm-page">
        <ModelList models={models} />
      </div>
    </>
  );
}
