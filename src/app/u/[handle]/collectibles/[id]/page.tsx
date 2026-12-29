import { AlbumLeadProvider } from "@/features/cabinet/AlbumLead";
import { publicCabinetOwner } from "@/lib/api/cabinet/public-owner";
import { sharedAccount } from "@/lib/api/core/site-routing";
import ModelAlbum from "@/features/cabinet/ModelAlbum";
import Guestbook from "@/features/cabinet/Guestbook";
import { OwnerStageAction } from "@/features/cabinet/StageAction";
/**
 * 公开展品页（指南 11）——/u/[handle]/collectibles/[id]
 *
 * 版式对齐概念图：作者行（头像/名称/「实体收藏 · 状态」/ 进入展柜箭头）→
 * 实物图集（轮播 + 圆点，点开原图）→ 型号标题 → 状态/品牌/盒数标签 →
 * 公开制作说明 → 使用的改件（缩略图行）→ 底部整宽「查看 TA 的展柜」。
 *
 * 隐私口径：`price`、`note`、`buildLog` 由 cabinetprivacy 钩子按身份过滤，
 * 公开页拿不到；本页只展示公开的 `craftNote`。
 */
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import { PublicItemShare } from "@/features/cabinet/SharePanel";
import { coverSource } from "@/features/cabinet/featured";
import { StatusBadge } from "@/components/ui/Badges";
import CollectionTagLinks from "@/features/cabinet/CollectionTagLinks";
import CollectibleMedia from "@/features/cabinet/CollectibleMedia";
import CollectibleOwnerEdit from "@/features/cabinet/CollectibleOwnerEdit";
import { modPartCover } from "@/features/modparts/ModPartCard";
import {
  getPublishedModPartsByIds,
  getPublicOwnedModel,
  getUserByHandle,
  listModTagsByLegacy,
} from "@/lib/api";
import { cabinetStatusMeta } from "@/lib/config";
import { formatDate } from "@/lib/utils";

interface Props {
  params: Promise<{ handle: string; id: string }>;
}

const itemPath = (handle: string, id: string) => "/u/" + encodeURIComponent(handle) + "/collectibles/" + encodeURIComponent(id);

const loadItem = cache(async (handle: string, id: string) => {
  const user = await (sharedAccount ? publicCabinetOwner(handle) : getUserByHandle(handle));
  if (!user) return { user: null as null, model: undefined };
  return { user, model: await getPublicOwnedModel(user.id, id) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) return { title: "展品" };
  const title = model.modelName + " · " + user.name + " 的展品";
  const description = user.name + " 在乐模 LEMO 展出的实体藏品" + (model.brand ? "（" + model.brand + "）" : "");
  const src = coverSource(model);
  const cover = src && /^(https:\/\/|\/[^/])/.test(src) ? src : "/apple-touch-icon.png";
  return {
    title, description,
    openGraph: { title, description, siteName: "乐模 LEMO", type: "website",
      url: "https://lemo67.com" + itemPath(handle, id),
      images: [new URL(cover, "https://lemo67.com").href] },
  };
}

export default async function CollectiblePage({ params }: Props) {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) notFound();

  /* 使用的改件：关系表读取 + 只取仍在公开的改件；已下架的只留自由文本 */
  const tags = await listModTagsByLegacy(model.id, false, model.ownerId);
  const partIds = [...new Set(tags.map((t) => t.modPartId).filter(Boolean))];
  const parts = partIds.length ? await getPublishedModPartsByIds(partIds) : [];
  const noteTags = tags.map((t) => t.note).filter((note) => note.trim() !== "");
  const statusLabel = cabinetStatusMeta[model.status]?.label ?? "";

  return (
    <AlbumLeadProvider key={model.id}>
      <TopBar title="藏品详情" showBack backHref={`/u/${handle}/cabinet`}>
        <CollectibleOwnerEdit ownerId={user.id} variant="icon" />
        <PublicItemShare title={model.modelName} path={itemPath(handle, id)} image={coverSource(model)} />
      </TopBar>
      <div className="lm-page lm-page--collectible lm-detail">
        {/* 作者行：概念图在内容最上方，右侧箭头进 TA 的展柜 */}
        <div className="lm-detail__author">
          <div className="lm-detail__author-id">
            <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={36} artSize={20} />
            <div className="lm-detail__author-text">
              <Link href={`/u/${user.handle}`} className="lm-muted">
                {user.name}
              </Link>
              <span className="lm-meta">实体收藏{statusLabel ? ` · ${statusLabel}` : ""}</span>
            </div>
          </div>
          <Link href={`/u/${handle}/cabinet`} className="lm-detail__author-cta" aria-label="进入 TA 的展柜">
            ›
          </Link>
        </div>

        <CollectibleMedia cover={model.cover} photos={model.photos ?? []} title={model.modelName} />

        <header className="lm-detail__section">
          <h1 className="lm-detail__title">{model.modelName}</h1>
          <OwnerStageAction model={model} />
          <div className="lm-detail__badges">
            <StatusBadge status={model.status} />
            {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
            {model.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{model.boxes} 盒</span> : null}
          </div>
        </header>

        {/* 制作说明：概念图里标题下的说明段位；作者只公开愿意公开的这一段 */}
        {model.craftNote ? <p className="lm-detail__text">{model.craftNote}</p> : null}

        <CollectionTagLinks model={{ ...model, modPartIds: partIds }} />
        {parts.length || noteTags.length ? (
          <section className="lm-detail__section">
            <h2 className="lm-detail__section-title">使用的改件</h2>
            {parts.length ? (
              <div className="lm-detail__parts">
                {parts.map((part) => (
                  <Link
                    key={part.id}
                    href={`/mod-parts/${part.id}`}
                    className="lm-detail__part"
                    aria-label={`查看改件：${part.title}`}
                  >
                    <span className="lm-detail__part-cover">
                      <Cover cover={modPartCover(part)} ratio="1-1" artSize={24} rounded />
                    </span>
                    <span className="lm-detail__part-text">
                      <span className="lm-ellipsis-1">{part.title}</span>
                      <span className="lm-meta lm-ellipsis-1">{part.authorName || "设计师"} · 查看作品</span>
                    </span>
                    <span className="lm-detail__part-cta" aria-hidden>
                      ›
                    </span>
                  </Link>
                ))}
              </div>
            ) : null}
            {noteTags.length ? <p className="lm-detail__part-note">{noteTags.join("；")}</p> : null}
          </section>
        ) : null}

        <Link href={`/u/${handle}/cabinet`} className="lm-btn lm-btn--secondary lm-detail__cabinet-cta">
          查看 TA 的展柜
        </Link>
        <p className="lm-detail__meta-foot">入柜 {formatDate(model.addedAt)}</p>
        <ModelAlbum model={model} editable={false} />
        <Guestbook modelId={model.id} ownerId={model.ownerId} />
      </div>
    </AlbumLeadProvider>
  );
}
