/**
 * 玩家公开展柜（路由 /u/[handle]/cabinet）——展柜「分享」按钮的落点。
 * 与 /u/[handle]（公开主页：设计作品 / 笔记 / 喜欢）是两件事：这里只看陈列，不混笔记。
 *
 * 结构按指南 10：顶部主人信息 + 分享；分区「作品 / 实体 / 虚拟 / 收藏集」（作品排第一）。
 * **不出现任何本人编辑工具**：本页恒以 mode="public" 渲染，编辑入口在 /cabinet。
 * 无需会话：数据面公开可读是既定设计（迁移 1792343522 头注原话——
 *   "读（list/view）保持公开 ""（展柜分享、广场、论坛本就公开浏览）"），
 *   故三路列表在 RSC 直取，匿名访客与登录用户看到同一份内容。
 * 作品列表只取已上架公开件（listModPartsPage 口径恒 status="published"）。
 */
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSetsPage, getOwnedModelsPage, getPostsByAuthor, getUserByHandle, getVirtualCollectiblesPage, listModPartsPage } from "@/lib/api";
import { featureFlags } from "@/lib/config";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function PublicCabinetPage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [modelsPage, virtualPage, setsPage, partsPage, notes] = await Promise.all([
    getOwnedModelsPage(user.id, 1, 24),
    getVirtualCollectiblesPage(user.id, 1, 12),
    getCollectionSetsPage(user.handle, 1, 12),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    getPostsByAuthor(user.id),
  ]);
  /* 获赞合计：概念图头部有这一项，用帖子获赞聚合（与公开主页同一口径） */
  const likes = notes.reduce((sum, note) => sum + (note.likes ?? 0), 0);

  return (
    <>
      <TopBar title={`${user.name}的展柜`} showBack backHref={`/u/${user.handle}`} />
      <div className="lm-page">
        <CabinetView
          mode="public"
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
          works={partsPage?.parts ?? []}
          likes={likes}
        />
      </div>
    </>
  );
}
