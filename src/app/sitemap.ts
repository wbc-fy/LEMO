import type { MetadataRoute } from "next";
import { getModPartCatalog } from "@/lib/api";
import { featureFlags } from "@/lib/config";

/**
 * sitemap（M0 SEO 收口，PLAN §5「条目页能被搜索引擎抓到」的落点）——
 * 收录：首页/预拼装/改件索引列表+各改件条目/设计师公开主页（去重）。
 * 不收录：登录态与个人数据页（/cabinet /me /notifications /messages /publish）、
 * 论坛帖（社区内容 SEO 策略另批定）。flag 关闭时退化为静态三页。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = "https://lemo67.com";
  const now = new Date();
  const statics: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now },
    { url: `${base}/build`, lastModified: now },
  ];
  if (!featureFlags.modPartsIndex) return statics;
  const { parts } = await getModPartCatalog();
  const handles = [...new Set(parts.map((p) => p.authorHandle).filter(Boolean))] as string[];
  return [
    ...statics,
    { url: `${base}/mod-parts`, lastModified: now },
    ...parts.map((p) => ({ url: `${base}/mod-parts/${p.id}`, lastModified: now })),
    ...handles.map((h) => ({ url: `${base}/u/${h}`, lastModified: now })),
  ];
}
