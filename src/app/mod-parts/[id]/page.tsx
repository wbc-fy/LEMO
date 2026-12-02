/**
 * 改件作品详情（路由 /mod-parts/[id]）——按 V3.1 指南 05 概念图 1:1 复刻（2026-12-03）。
 *
 * 结构：作者行（含关注）→ 大图横滑图集（1:1 概念图的整图吸附 + 计数 + 缩略点）→
 * 标题/分类/适配机体/简介 → 在线 3D 体验 + 授权 + 设计师店铺 + 玩家装机实例 →
 * 评论区；主操作放固定吸底互动栏（收藏 / 分享 / 店铺直达）。
 *
 * 数据面：React.cache 去重（metadata 与页体各取一次只打一遍库）。
 * 3D 入口用 canPreviewModPart 判「真能预览」，票据路径没加工完的作品不挂空入口。
 * 店铺：作者名下未停用的店铺（主分支暂无 mod_parts.shopIds 关联列，先全量展示作者店铺）。
 */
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
import PartComments from "@/features/modparts/PartComments";
import ShareWorkButton from "@/features/modparts/ShareWorkButton";
import FavoritePartButton from "@/features/modparts/FavoritePartButton";
import FollowButton from "@/features/profile/FollowButton";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { getModPartInstances } from "@/lib/api/cabinet";
import { getModPartPublic, getKits, listShopsByOwner } from "@/lib/api/modparts";
import { featureFlags, modPartLicenseMeta } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";

const loadPart = cache(async (id: string) => getModPartPublic(id));

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const part = await loadPart(id);
  if (!part) return { title: "改件不存在" };
  return { title: `${part.title} · 改件作品`, description: part.intro ?? undefined };
}

export default async function ModPartDetailPage({ params }: Props) {
  const { id } = await params;
  if (!featureFlags.modPartsIndex) notFound();
  const part = await loadPart(id);
  if (!part) notFound();

  const [kits, shops, instances] = await Promise.all([
    part.fitText ? [] : getKits(),
    listShopsByOwner(part.authorId).then((items) => items.filter((shop) => shop.status !== "disabled")),
    getModPartInstances(part.id),
  ]);

  const fitTags = (part.fitText ? part.fitText.split(/[,，、;；]+/) : kits.filter((kit) => part.kitIds.includes(kit.id)).map((kit) => kit.name))
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 6);
  const hasModel = canPreviewModPart(part);
  const awaitingDisplayFile = part.license === "display" && !part.processedKey;

  const author = (
    <span className="lm-work-bar__author">
      <AvatarLink handle={part.authorHandle} name={part.authorName} cover={part.authorAvatar} size={40} artSize={18} />
      <span className="lm-work-bar__identity">
        <span className="lm-row">
          {part.authorHandle ? (
            <Link href={`/u/${encodeURIComponent(part.authorHandle)}`} className="lm-ellipsis-1">
              {part.authorName || part.authorHandle}
            </Link>
          ) : (
            <span className="lm-ellipsis-1">{part.authorName || "设计师"}</span>
          )}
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
        {/* ① 作者行：谁做的 + 一键关注 */}
        <div className="lm-work__author-line">
          {author}
          {part.authorHandle ? <FollowButton profileUserId={part.authorId} compact /> : null}
        </div>

        {/* ② 大图图集：横滑整图吸附 + 计数 + 缩略点，点击进灯箱 */}
        <section className="lm-work__gallery" aria-label="作品图片">
          <ModPartPhotos key={part.id} partId={part.id} photos={part.effectPhotos} cover={modPartCover(part)} />
          {!part.effectPhotos.length ? <p className="lm-meta">设计师尚未添加效果图</p> : null}
        </section>

        {/* ③ 标题 / 品类 / 适配机体 / 简介 */}
        <div className="lm-work__summary lm-col lm-col--loose">
          <h1 className="lm-title">{part.title}</h1>
          {part.category || fitTags.length ? (
            <div className="lm-browse__categories">
              {part.category ? (
                <Link href={`/build?cat=${encodeURIComponent(part.category)}`} className="lm-chip">{part.category}</Link>
              ) : null}
              {[...new Set(fitTags)].map((tag) => <span key={tag} className="lm-tag">{tag}</span>)}
            </div>
          ) : null}
          {part.intro ? <p className="lm-moddetail__intro">{part.intro}</p> : null}
        </div>

        {/* ④ 3D 体验 / 授权 / 店铺 / 装机实例：都在「作品本身」之后 */}
        {hasModel || shops.length || instances.length ? (
          <div className="lm-work__extras lm-col lm-col--loose">
            {hasModel ? (
              <section className="lm-work__section" aria-label="在线 3D 体验">
                <ModPartViewer key={part.id} partId={part.id} placement={part.placement} body={part.displayBody} poster={part.effectPhotos[0]?.url} />
                {awaitingDisplayFile ? (
                  <p className="lm-muted">展示档暂不可下载。</p>
                ) : (
                  <div className="lm-row">
                    <LicenseBadge license={part.license} />
                    <span className="lm-muted">{modPartLicenseMeta[part.license].desc}</span>
                  </div>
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

        {/* ⑤ 评论区（comments 集合 targetType=mod_part 分流） */}
        <PartComments partId={part.id} />
      </article>

      {/* ⑥ 固定吸底互动栏：收藏 / 分享 / 店铺直达（主操作恒在手边） */}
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
