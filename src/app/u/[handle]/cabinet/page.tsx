/**
 * 玩家公开展柜（路由 /u/[handle]/cabinet）——展柜「分享」按钮的落点。
 * 与 /u/[handle]（公开主页：笔记 / 喜欢）是两件事：这里只看收藏陈列，不混笔记。
 * 无需会话：数据面公开可读是既定设计（迁移 1792343522 头注原话——
 *   "读（list/view）保持公开 ""（展柜分享、广场、论坛本就公开浏览）"），
 *   故三路列表在 RSC 直取，匿名访客与登录用户看到同一份内容。
 */
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSets, getOwnedModels, getUserByHandle, getVirtualCollectibles } from "@/lib/api";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function PublicCabinetPage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [models, virtual, sets] = await Promise.all([
    getOwnedModels(user.id),
    getVirtualCollectibles(user.id),
    getCollectionSets(user.handle),
  ]);

  return (
    <>
      <TopBar title={`${user.name}的展柜`} showBack backHref={`/u/${user.handle}`} />
      <div className="lm-page">
        <CabinetView
          mode="public"
          owner={user}
          initialModels={models.map(({ price, baseUpdated, ...model }) => model)}
          initialVirtual={virtual}
          initialSets={sets}
        />
      </div>
    </>
  );
}
