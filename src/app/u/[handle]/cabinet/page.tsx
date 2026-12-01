import { notFound } from "next/navigation";
import CabinetView from "@/features/cabinet/CabinetView";
import { getCollectionSets, getOwnedModels, getPostsByAuthor, getUserByHandle, getVirtualCollectibles } from "@/lib/api";
import { listModPartsPage } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import type { OwnedModel, VirtualCollectible } from "@/lib/types";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function PublicCabinetPage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [models, virtual, sets, notes, works] = await Promise.all([
    getOwnedModels(user.id),
    getVirtualCollectibles(user.id),
    getCollectionSets(user.handle),
    getPostsByAuthor(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id }) : Promise.resolve(null),
  ]);
  // 客户端序列化只带展陈所需字段，价格、入库盒数、备注、制作日志及版本信息留在本人页。
  const exhibits = models.map(({ id, ownerId, modelName, brand, status, cover, addedAt, photos }): OwnedModel => ({
    id, ownerId, modelName, brand, status, cover, addedAt, photos, boxes: 1,
  }));
  const previews = virtual.map(({ id, ownerId, modelName, modelId, mode, completedAt, cover, achievementIds, photos }): VirtualCollectible => ({
    id, ownerId, modelName, modelId, mode, completedAt, cover, achievementIds, photos,
  }));

  return (
    <CabinetView
      mode="public"
      owner={user}
      initialModels={exhibits}
      initialVirtual={previews}
      initialSets={sets.filter((set) => set.isPublic)}
      publicExhibitIds={models.filter((model) => model.baseUpdated).map((model) => model.id)}
      works={works}
      totalLikes={notes.reduce((sum, note) => sum + (note.likes ?? 0), 0)}
    />
  );
}
