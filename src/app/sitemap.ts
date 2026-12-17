import type { MetadataRoute } from "next";
import { listModPartsPage } from "@/lib/api";
import { featureFlags } from "@/lib/config";

/**
 * sitemap（M0 SEO 收口，PLAN §5「条目页能被搜索引擎抓到」的落点）——
 * 收录：首页/资料库/预拼装/改件索引列表+各改件条目/设计师公开主页（去重）。
 * 不收录：登录态与个人数据页（/cabinet /me /notifications /messages /publish）、
 * 论坛帖（社区内容 SEO 策略另批定）。flag 关闭时退化为静态三页。
 * B3：翻页取全量已发布改件（单页 200 上限不再截断后页；20 页 = 4000 件安全帽）。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = "https://lemo67.com";
  const now = new Date();
  const statics: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now },
    { url: `${base}/build`, lastModified: now },
    { url: `${base}/kits` },
  ];
  if (!featureFlags.modPartsIndex) return statics;
  const parts: Awaited<ReturnType<typeof listModPartsPage>>["parts"] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await listModPartsPage({ page, perPage: 200 });
    parts.push(...r.parts);
    if (page >= r.totalPages || r.parts.length === 0) break;
  }
  const handles = [...new Set(parts.map((p) => p.authorHandle).filter(Boolean))] as string[];
  return [
    ...statics,
    { url: `${base}/mod-parts` },
    ...parts.map((p) => ({ url: `${base}/mod-parts/${p.id}`, lastModified: now })),
    ...handles.map((h) => ({ url: `${base}/u/${h}`, lastModified: now })),
  ];
}
