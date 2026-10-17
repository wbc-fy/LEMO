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

  /* 藏品查找表：收藏集"引用"藏品而非重复数据（底层唯一） */
  const models = await getOwnedModels(user.id);
  const modelsById: Record<string, OwnedModel | undefined> = {};
  for (const m of models) modelsById[m.id] = m;

  return (
    <>
      <TopBar title={set.title} showBack backHref={`/u/${handle}`} />
      <div className="lm-page lm-col" style={{ gap: 16 }}>
        {!set.isPublic ? (
          /* 未公开状态：仅提示，不泄露内容 */
          <EmptyState icon={<IconLock size={40} strokeWidth={1.5} />} text="这个收藏集尚未公开，仅作者可见" />
        ) : (
          <>
            <Cover cover={set.cover} ratio="16-9" emojiSize={52} rounded />
            <header className="lm-col" style={{ gap: 4 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800 }}>{set.title}</h1>
              {set.subtitle ? <p className="lm-muted">{set.subtitle}</p> : null}
              <p className="lm-meta">
                作者 <Link href={`/u/${handle}`} style={{ color: "var(--lemo-primary)" }}>{user.name}</Link>
                 · 更新于 {timeAgo(set.updatedAt)}
              </p>
            </header>
            <CollectionBlocks blocks={set.blocks} modelsById={modelsById} />
          </>
        )}
      </div>
    </>
  );
}
