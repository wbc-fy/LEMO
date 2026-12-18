/**
 * 全局搜索页（指南 02）——/search
 *
 * 页面壳是 RSC：只直传预拼装包（静态目录，搜索页客户端过滤）；
 * 搜索状态、防抖、URL 同步、分区取数全在 SearchView（客户端）。
 * 全屏路由（隐藏底部导航）：搜索是从顶栏进入的临时任务页。
 */
import type { Metadata } from "next";
import { searchTab } from "@/features/search/searchUtils";
import SearchView from "@/features/search/SearchView";
import { getBuildModels } from "@/lib/api";

export const metadata: Metadata = { title: "搜索" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  /* 预拼装包读失败不拖垮整页，模型档案等分组独立查询 */
  const models = await getBuildModels().catch(() => []);
  const { tab } = await searchParams;
  return <SearchView models={models} initialTab={searchTab(Array.isArray(tab) ? tab[0] : tab)} />;
}
