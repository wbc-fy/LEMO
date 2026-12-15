/**
 * 模型知识最小页面（P3 接入，路由 /models/[slug]）。
 *
 * - slug 只有两种合法形状：
 *   1) 档案 canonicalId：bandai-<series>-<scale>-<itemNo>（如 bandai-rg-1-144-2101510）；
 *   2) 制作资料文件名：decal、surface 等（docs/models/guides/<slug>.md）。
 * - 全部为**服务端只读**：档案来自 docs/models/batch-*.json，正文来自 guides/<slug>.md；
 * - `generateStaticParams` 让 175 个已知页面在构建期静态化，未知 slug 走 notFound()；
 * - 不新建导航入口；页面可直接访问，供引用卡片落到真实站内地址；
 * - 展示组件在 `src/features/models/ModelViews.tsx`（page 文件只允许约定导出）。
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import TopBar from "@/components/ui/TopBar";
import { GuideBody, ProfileView } from "@/features/models/ModelViews";
import { getAllModelSlugs, getModelPage, getModelPageTitle } from "@/lib/models/catalog";

type ModelPageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return getAllModelSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: ModelPageProps): Promise<Metadata> {
  const { slug } = await params;
  const title = getModelPageTitle(slug);
  return {
    title: title ?? "模型资料",
    description: title ? `${title}：站内模型档案与制作资料` : "站内模型档案与制作资料",
  };
}

export default async function ModelPage({ params }: ModelPageProps) {
  const { slug } = await params;
  const data = getModelPage(slug);
  if (!data) notFound();

  return (
    <>
      <TopBar title="模型资料" showBack backHref="/help" />
      {data.kind === "profile" ? (
        <ProfileView profile={data.profile} />
      ) : (
        <GuideBody guide={data.guide} markdown={data.markdown} />
      )}
    </>
  );
}
