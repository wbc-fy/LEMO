/**
 * 公开收藏集页（指南 12）——/u/[handle]/collections/[id]
 *
 * 版式对齐概念图：顶栏（返回 + 标题 + 分享）→ 主题大图 → 标题 →
 * 作者行（头像/名称/「N 件藏品 · 公开收藏集」/ 进入展柜箭头）→
 * 说明 → 作者编排的内容块（图文与藏品区同一阅读节奏）。
 *
 * 未公开集合只提示不泄露内容；失效引用由 CollectionBlocks 局部提示。
 */
import { publicCabinetOwner } from "@/lib/api/cabinet/public-owner";
import { sharedAccount } from "@/lib/api/core/site-routing";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import PageShareButton from "@/components/ui/PageShareButton";
import { IconLock } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import CollectionBlocks from "@/features/cabinet/CollectionBlocks";
import { getCollectionSet, getOwnedModelsByIds, getUserByHandle } from "@/lib/api";
import type { OwnedModel } from "@/lib/types";

interface Props {
  params: Promise<{ handle: string; id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id } = await params;
  const set = await getCollectionSet(handle, id);
  return { title: set?.title ?? "收藏集" };
}

export default async function CollectionPage({ params }: Props) {
  const { handle, id } = await params;
  const user = await (sharedAccount ? publicCabinetOwner(handle) : getUserByHandle(handle));
  if (!user) notFound();
  const set = await getCollectionSet(handle, id);
  if (!set) notFound();

  /* 藏品查找表：收藏集只引用藏品（底层唯一，不复制数据） */
  /* R-10：只按收藏集实际引用的 id 取藏品，不再拉整个展柜。 */
  const referencedIds = (set.blocks ?? []).flatMap((block) => block.modelIds ?? []);
  const models = await getOwnedModelsByIds(user.id, referencedIds);
  const modelsById: Record<string, OwnedModel | undefined> = {};
  for (const m of models) modelsById[m.id] = m;

  /* 概念图「N 件藏品」= 各区块实际引用到的有效藏品数（同一件只算一次） */
  const referenced = new Set<string>();
  for (const block of set.blocks ?? []) {
    for (const modelId of block.modelIds ?? []) referenced.add(modelId);
  }
  const modelCount = [...referenced].filter((modelId) => modelsById[modelId]).length;

  return (
    <>
      <TopBar title={set.title} showBack backHref={`/u/${handle}/cabinet`}>
        <PageShareButton title={set.title} ariaLabel="分享这个收藏集" labeled={false} />
      </TopBar>
      <div className="lm-page lm-detail">
        {!set.isPublic ? (
          /* 未公开状态：只提示，不泄露内容（§09.2 状态矩阵） */
          <EmptyState icon={<IconLock size={40} strokeWidth={1.5} />} text="这个收藏集尚未公开，仅作者可见" />
        ) : (
          <>
            <Cover cover={set.cover} ratio="16-9" artSize={52} rounded />
            <h1 className="lm-detail__title">{set.title}</h1>
            {/* 作者行：概念图在标题下，右侧箭头回展柜 */}
            <div className="lm-detail__author">
              <div className="lm-detail__author-id">
                <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={36} artSize={20} />
                <div className="lm-detail__author-text">
                  <Link href={`/u/${user.handle}`} className="lm-muted">
                    {user.name}
                  </Link>
                  <span className="lm-meta">
                    {modelCount} 件藏品 · 公开收藏集
                  </span>
                </div>
              </div>
              <Link href={`/u/${handle}/cabinet`} className="lm-detail__author-cta" aria-label="进入 TA 的展柜">
                ›
              </Link>
            </div>
            {set.subtitle ? <p className="lm-detail__text">{set.subtitle}</p> : null}
            <CollectionBlocks blocks={set.blocks} modelsById={modelsById} />
          </>
        )}
      </div>
    </>
  );
}
