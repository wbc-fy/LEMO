import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import { ModPartDownload, ModPartShops } from "@/features/modparts/ModPartActions";
import ModPartPhotos from "@/features/modparts/ModPartPhotos";
import ModPartViewer from "@/features/modparts/ModPartViewer";
import ShareWorkButton from "@/features/modparts/ShareWorkButton";
import FavoritePartButton from "@/features/modparts/FavoritePartButton";
import FollowButton from "@/features/profile/FollowButton";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { getModPartInstances } from "@/lib/api/cabinet";
import { getModPartPublic, getKits, listShopsByOwner } from "@/lib/api/modparts";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";

const loadPart = cache(getModPartPublic);

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const part = await loadPart((await params).id);
  if (!part) return { title: "改件不存在" };
  return { title: `${part.title} · 改件作品`, description: part.intro ?? undefined };
}

export default async function ModPartDetailPage({ params }: Props) {
  if (!featureFlags.modPartsIndex) notFound();
  const part = await loadPart((await params).id);
  if (!part) notFound();

  const [kits, shops, instances] = await Promise.all([
    part.fitText ? [] : getKits(),
    listShopsByOwner(part.authorId).then((items) => items.filter((shop) =>
      shop.status !== "disabled" && (part.shopIds === undefined || part.shopIds.includes(shop.id)))),
    getModPartInstances(part.id),
  ]);
  const fitTags = (part.fitText ? part.fitText.split(/[,，、;；]+/) : kits.filter((kit) => part.kitIds.includes(kit.id)).map((kit) => kit.name))
    .map((tag) => tag.trim()).filter(Boolean).slice(0, 6);
  const hasModel = canPreviewModPart(part);
  const awaitingDisplayFile = part.license === "display" && !part.processedKey;
  const author = (
    <span className="lm-work-bar__author">
      <AvatarLink handle={part.authorHandle} name={part.authorName} cover={part.authorAvatar} size={40} artSize={18} />
      <span className="lm-work-bar__identity">
        <span className="lm-row">
          {part.authorHandle ? <Link href={`/u/${encodeURIComponent(part.authorHandle)}`} className="lm-ellipsis-1">
            {part.authorName || part.authorHandle}
          </Link> : <span className="lm-ellipsis-1">{part.authorName || "设计师"}</span>}
          {part.authorOfficial ? <VerifyBadge /> : null}
        </span>
        {part.authorHandle ? <span className="lm-meta lm-ellipsis-1">@{part.authorHandle}</span> : null}
      </span>
    </span>
  );

  return (
    <>
      <TopBar title="作品详情" showBack backHref="/mod-parts" className="lm-work-bar" />
      <article className="lm-page lm-work">
        <div className="lm-work__author-line">
          {author}
          {part.authorHandle ? <FollowButton profileUserId={part.authorId} compact /> : null}
        </div>
        <section className="lm-work__gallery" aria-label="作品图片">
          <ModPartPhotos key={part.id} partId={part.id} photos={part.effectPhotos} cover={modPartCover(part)} />
          {!part.effectPhotos.length ? <p className="lm-meta">设计师尚未添加效果图</p> : null}
        </section>
        <div className="lm-work__summary lm-col lm-col--loose">
          <h1 className="lm-title">{part.title}</h1>
          {part.category || fitTags.length ? (
            <div className="lm-browse__categories">
              {part.category ? <Link href={`/mod-parts?cat=${encodeURIComponent(part.category)}`} className="lm-chip">{part.category}</Link> : null}
              {[...new Set(fitTags)].map((tag) => <span key={tag} className="lm-tag">{tag}</span>)}
            </div>
          ) : null}
          {part.intro ? <p className="lm-moddetail__intro">{part.intro}</p> : null}
        </div>
        {hasModel || shops.length || instances.length ? (
          <div className="lm-work__extras lm-col lm-col--loose">
            {hasModel ? (
              <section className="lm-work__section" aria-label="在线 3D 体验">
                <ModPartViewer key={part.id} partId={part.id} placement={part.placement} body={part.displayBody} poster={part.effectPhotos[0]?.url} />
                {awaitingDisplayFile ? (
                  <p className="lm-muted">展示档暂不可下载。</p>
                ) : (
                  <div className="lm-row"><LicenseBadge license={part.license} /><span className="lm-muted">{modPartLicenseMeta[part.license].desc}</span></div>
                )}
                <ModPartDownload partId={part.id} license={part.license} processedKey={part.processedKey} />
              </section>
            ) : null}
            {shops.length ? (
              <section id="design-shops" className="lm-work__section">
                <h2 className="lm-section-title">设计师店铺</h2>
                <ModPartShops partId={part.id} shops={shops} />
              </section>
            ) : null}
            {instances.length ? (
              <section className="lm-work__section">
                <h2 className="lm-section-title">玩家装机实例</h2>
                {instances.map((instance) => instance.ownerHandle ? (
                  <Link key={instance.id} href={`/u/${encodeURIComponent(instance.ownerHandle)}/cabinet`} className="lm-list-item">
                    <span className="lm-list-item__main lm-ellipsis-1">{instance.name}</span>
                    <span className="lm-meta lm-ellipsis-1">{instance.ownerName || instance.ownerHandle} 的展柜</span>
                  </Link>
                ) : <p key={instance.id} className="lm-muted">{instance.name}</p>)}
                <p className="lm-meta">来自玩家公开展柜的改件关联。</p>
              </section>
            ) : null}
          </div>
        ) : null}
      </article>
      <div className="lm-v31-work-actions">
        <div className="lm-v31-work-actions__inner">
          <FavoritePartButton partId={part.id} />
          <ShareWorkButton title={part.title} labeled />
          {shops.length ? <a href="#design-shops" className="lm-btn lm-btn--primary">设计师店铺</a> : null}
        </div>
      </div>
    </>
  );
}
