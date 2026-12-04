/**
 * 公开收藏集页（指南 12）——/u/[handle]/collections/[id]
 *
 * 结构：主题大图 → 标题/说明 → 作者行（头像/昵称进主页、右上分享）→
 * 作者编排的内容块（图文区 + 藏品区同一阅读节奏）→ 页尾回展柜。
 *
 * 渲染器与编辑器预览共用 CollectionBlocks（预览=发布效果）。未公开集合只给
 * 「仅作者可见」提示，不泄露内容；失效引用由 CollectionBlocks 局部提示。
 */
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
import { getCollectionSet, getOwnedModels, getUserByHandle } from "@/lib/api";
import type { OwnedModel } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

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
  const user = await getUserByHandle(handle);
  if (!user) notFound();
  const set = await getCollectionSet(handle, id);
  if (!set) notFound();

  /* 藏品查找表：收藏集只引用藏品（底层唯一，不复制数据） */
  const models = await getOwnedModels(user.id);
  const modelsById: Record<string, OwnedModel | undefined> = {};
  for (const m of models) modelsById[m.id] = m;

  return (
    <>
      <TopBar title={set.title} showBack backHref={`/u/${handle}/cabinet`} />
      <div className="lm-page lm-col" style={{ gap: 16 }}>
        {!set.isPublic ? (
          /* 未公开状态：只提示，不泄露内容（§09.2 状态矩阵） */
          <EmptyState icon={<IconLock size={40} strokeWidth={1.5} />} text="这个收藏集尚未公开，仅作者可见" />
        ) : (
          <>
            <Cover cover={set.cover} ratio="16-9" artSize={52} rounded />
            <header className="lm-col" style={{ gap: 6 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>{set.title}</h1>
              {set.subtitle ? <p className="lm-muted">{set.subtitle}</p> : null}
            </header>
            {/* 作者行：头像/昵称进公开主页；分享保持在用户可复制的公开链接 */}
            <div className="lm-row lm-row--between" style={{ gap: 8 }}>
              <div className="lm-row" style={{ gap: 8, minWidth: 0 }}>
                <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={36} artSize={20} />
                <div className="lm-col" style={{ minWidth: 0 }}>
                  <Link href={`/u/${user.handle}`} className="lm-muted">
                    {user.name}
                  </Link>
                  <span className="lm-meta">更新于 {timeAgo(set.updatedAt)}</span>
                </div>
              </div>
              <PageShareButton title={set.title} ariaLabel="分享这个收藏集" />
            </div>
            <CollectionBlocks blocks={set.blocks} modelsById={modelsById} />
            <div className="lm-row lm-row--between">
              <Link href={`/u/${user.handle}`} className="lm-muted">
               看 TA 的主页
              </Link>
              <Link href={`/u/${handle}/cabinet`} className="lm-muted">
                查看 TA 的展柜 →
              </Link>
            </div>
          </>
        )}
      </div>
    </>
  );
}
