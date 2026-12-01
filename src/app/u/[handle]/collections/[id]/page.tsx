/**
 * 公开收藏集页（路由 /u/[handle]/collections/[id]）
 * 渲染器与编辑器预览共用 CollectionBlocks，保证"预览=发布效果"。
 * 未公开收藏集：他人访问显示"未公开"状态（§09.2 状态矩阵）。
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import Cover from "@/components/ui/Cover";
import ProfileShare from "@/features/profile/ProfileShare";
import { IconLock } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import CollectionBlocks from "@/features/cabinet/CollectionBlocks";
import { getCollectionSet, getOwnedModels, getUserByHandle } from "@/lib/api";
import type { OwnedModel } from "@/lib/types";

interface Props {
  params: Promise<{ handle: string; id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id } = await params;
  const set = await getCollectionSet(handle, id);
  return { title: set?.isPublic ? set.title : "收藏集" };
}

export default async function CollectionPage({ params }: Props) {
  const { handle, id } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();
  const set = await getCollectionSet(handle, id);
  if (!set) notFound();

  /* 藏品查找表：收藏集"引用"藏品而非重复数据（底层唯一） */
  const models = set.isPublic ? await getOwnedModels(user.id) : [];
  const modelsById: Record<string, OwnedModel | undefined> = {};
  for (const { id, ownerId, modelName, brand, status, cover, addedAt } of models) {
    modelsById[id] = { id, ownerId, modelName, brand, status, cover, addedAt, boxes: 1 };
  }
  const itemCount = new Set(set.blocks.flatMap((block) =>
    (block.modelIds ?? []).filter((id) => modelsById[id]),
  )).size;

  return (
    <>
      <TopBar title="收藏集" showBack backHref={`/u/${handle}/cabinet`}>
        {set.isPublic ? <ProfileShare label="分享收藏集" /> : null}
      </TopBar>
      <div className="lm-page lm-v31-detail">
        {!set.isPublic ? (
          /* 未公开状态：仅提示，不泄露内容 */
          <EmptyState icon={<IconLock size={40} strokeWidth={1.5} />} text="这个收藏集尚未公开，仅作者可见" />
        ) : (
          <>
            <Cover cover={set.cover} ratio="16-9" artSize={52} rounded />
            <header className="lm-col" style={{ gap: 4 }}>
              <h1 className="lm-title">{set.title}</h1>
              <Link className="lm-v31-profile-person lm-v31-collection-author" href={`/u/${handle}/cabinet`}>
                <span className="lm-v31-profile-avatar"><Cover cover={user.avatar} ratio="1-1" artSize={22} /></span>
                <span className="lm-v31-profile-person__text">
                  <b>{user.name}</b>
                  <span className="lm-meta">{itemCount} 件藏品 · 公开收藏集</span>
                </span>
              </Link>
              {set.subtitle ? <p className="lm-muted">{set.subtitle}</p> : null}
            </header>
            <CollectionBlocks blocks={set.blocks} modelsById={modelsById} ownerHandle={handle}
              publicExhibitIds={models.filter((model) => model.baseUpdated).map((model) => model.id)} />
          </>
        )}
      </div>
    </>
  );
}
