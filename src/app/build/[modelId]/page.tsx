/**
 * 3D 工作台页面（路由 /build/[modelId]，全屏 + 隐藏底部导航）
 * - 型号不存在 → 404
 * - 型号存在但资料未就绪 → 工作台内部展示"模型包不可用"状态（§09.2）
 * - 工作台主体经 WorkbenchLoader 动态导入，进入路由才下载（§05.2）
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import WorkbenchLoader from "@/features/build/WorkbenchLoader";
import { getBuildModelDetail } from "@/lib/api";

interface Props {
  params: Promise<{ modelId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { modelId } = await params;
  const model = await getBuildModelDetail(modelId);
  return { title: model ? `${model.name} · 工作台` : "3D 工作台" };
}

export default async function WorkbenchPage({ params }: Props) {
  const { modelId } = await params;
  const model = await getBuildModelDetail(modelId);
  if (!model) notFound();
  return <WorkbenchLoader model={model} />;
}
