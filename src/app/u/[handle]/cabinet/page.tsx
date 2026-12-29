/**
 * 玩家公开展柜（路由 /u/[handle]/cabinet）——展柜「分享」按钮的落点。
 * 与 /u/[handle]（公开主页：设计作品 / 笔记 / 喜欢）是两件事：这里只看陈列，不混笔记。
 *
 * 展柜统一从实体收藏开始，另设虚拟收藏和收藏集。
 * **不出现任何本人编辑工具**：本页恒以 mode="public" 渲染，编辑入口在 /cabinet。
 * 无需会话：数据面公开可读是既定设计（迁移 1792343522 头注原话——
 *   "读（list/view）保持公开 ""（展柜分享、广场、论坛本就公开浏览）"），
 *   故三路列表在 RSC 直取，匿名访客与登录用户看到同一份内容。
 */
import { publicCabinetOwner } from "@/lib/api/cabinet/public-owner";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import RetryShelf from "./RetryShelf";
import CabinetView from "@/features/cabinet/CabinetView";
import { apiConfig } from "@/lib/config";
import { pb, toolPublic } from "@/lib/pocketbase";
import type { Journal } from "@/features/cabinet/journalTypes";
import { getAuthorSummary } from "@/lib/api/posts/authorStats";
import { getShowcaseReferences, getCabinetStage, getCollectionSetsPage, getOwnedModelsPage, getUserByHandle, getVirtualCollectiblesPage } from "@/lib/api";

export const dynamic = "force-dynamic";

async function showcase(owner: string) {
  if (apiConfig.backend === "mock") return;
  const result = await (sharedAccount ? toolPublic() : pb()).send<{owner:string;view:Partial<Journal>|null}>("/api/lemo/cabinet/showcase", {
    ...(sharedAccount ? { credentials: "omit" as const, redirect: "error" as const } : {}),
    method: "GET", query: { owner }, cache: "no-store", requestKey: null,
  }).catch(() => null);
  return result?.owner === owner ? result.view ?? undefined : undefined;
}

interface Props {
  params: Promise<{ handle: string }>;
}

const publicShelf = cache(async (handle: string) => {
  const user = await (sharedAccount ? publicCabinetOwner(handle) : getUserByHandle(handle));
  if (!user) notFound();

  const result = await Promise.all([
    getOwnedModelsPage(user.id, 1, 24, {}, true),
    getVirtualCollectiblesPage(user.id, 1, 12, {}, true),
    getCollectionSetsPage(user.handle, 1, 12),
    (sharedAccount
      ? getUserByHandle(handle).then(author => author?.handle === user.handle ? getAuthorSummary(author.id) : null)
      : getAuthorSummary(user.id)).catch(() => null),
    getCabinetStage(user.id),
    showcase(user.id),
  ]).catch(() => null);
  if (!result) return null;
  const [modelsPage, virtualPage, setsPage, notes, stage, journal] = result;
  return { user, modelsPage, virtualPage, setsPage, notes, stage, journal };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const shelf = await publicShelf(handle);
  if (!shelf) return { title: "公开展柜" };
  const { user, modelsPage, virtualPage, stage, journal } = shelf;
  const title = journal?.name || user.name + "的展柜";
  const count = modelsPage.totalItems + virtualPage.totalItems;
  const description = [count + " 件收藏", journal?.intro || "来乐模看看我的模型和制作心得"].join(" · ").slice(0, 100);
  const src = stage[0]?.cover.url || modelsPage.items.find(m => m.cover.url)?.cover.url;
  const cover = src && (/^https:\/\//.test(src) || /^\/[^/]/.test(src)) ? src : "/apple-touch-icon.png";
  return {
    title, description,
    openGraph: { title, description, siteName: "乐模 LEMO", type: "website",
      url: "https://lemo67.com/u/" + encodeURIComponent(handle) + "/cabinet",
      images: [new URL(cover, "https://lemo67.com").href] },
  };
}

export default async function PublicCabinetPage({ params }: Props) {
  const { handle } = await params;
  const shelf = await publicShelf(handle);
  if (!shelf) return <>
    <TopBar title="公开展柜" showBack backHref={`/u/${handle}`} />
    <div className="lm-page"><RetryShelf /></div>
  </>;
  const { user, modelsPage, virtualPage, setsPage, notes, stage, journal } = shelf;
  const loaded = new Set([...modelsPage.items,...virtualPage.items].map(m=>m.id));
  const ids = [...(journal?.favorites??[]),...(journal?.albums??[]).flatMap(a=>a.ids)];
  const references = await getShowcaseReferences(user.id, ids.filter(id=>!loaded.has(id)));
  /* 获赞合计：概念图头部有这一项，用帖子获赞聚合（与公开主页同一口径） */
  const likes = notes?.likes;

  return (
    <>
      <TopBar title="公开展柜" showBack backHref={`/u/${user.handle}`}><div id="cabinet-actions" /></TopBar>
      <div className="lm-page">
        <CabinetView key={user.id}
          mode="public"
          publicJournal={journal}
          references={references}
          initialStage={stage}
          owner={user}
          initialModels={modelsPage.items}
          initialVirtual={virtualPage.items}
          initialSets={setsPage.items}
          initialPaging={{
            /* R-10 后续：paged 一并下传——hook 据此决定搜索/筛选/排序走服务端
               （真分页）还是客户端全量过滤（离线/本地演示回落） */
            models: { page: modelsPage.page, totalItems: modelsPage.totalItems, totalPages: modelsPage.totalPages, perPage: modelsPage.perPage, paged: modelsPage.paged },
            virtual: { page: virtualPage.page, totalItems: virtualPage.totalItems, totalPages: virtualPage.totalPages, perPage: virtualPage.perPage, paged: virtualPage.paged },
            sets: { page: setsPage.page, totalItems: setsPage.totalItems, totalPages: setsPage.totalPages, perPage: setsPage.perPage, paged: setsPage.paged },
          }}
          likes={likes}
        />
      </div>
    </>
  );
}
