/**
 * 改件作品详情（路由 /mod-parts/[id]）——按 V3.1 指南 05 概念图 1:1 复刻（2026-12-03）。
 *
 * 对齐概念图的首屏顺序：
 *   作者行（头像 / 名称 / 简介 + 关注）
 *   → 一张大图（横滑整图吸附 + 底部圆点，点击进灯箱）
 *   → 标题 + 品类/适配胶囊 + 介绍
 *   → 「在线 3D 体验」入口行（点了才动态加载 three.js，见 Part3DEntry）
 *   → 「适配机体」入口行
 *   → 授权档 / 设计师店铺 / 玩家装机实例
 *   → 评论区
 *   固定互动栏：♡ 赞 / ☆ 收藏 / 💬 评论（锚到评论区）+ 设计师店铺主按钮
 *
 * 数据面：React.cache 去重（metadata 与页体各取一次只打一遍库）。
 * 3D 入口用 canPreviewModPart 判「真能预览」，票据路径没加工完的作品不挂空入口。
 * 店铺：展示作品关联的作者店铺，停用渠道不展示。
 */
import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import { IconBuild, IconChevronRight, IconComment, IconHeart, IconShare } from "@/components/ui/Icons";
import { ModPartDownload, ModPartShops } from "@/features/modparts/ModPartActions";
import ModPartPhotos from "@/features/modparts/ModPartPhotos";
import Part3DEntry from "@/features/modparts/Part3DEntry";
import PartComments from "@/features/modparts/PartComments";
import ShareWorkButton from "@/features/modparts/ShareWorkButton";
import FavoritePartButton from "@/features/modparts/FavoritePartButton";
import LikePartButton from "@/features/modparts/LikePartButton";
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
    listShopsByOwner(part.authorId).then((items) => items.filter((shop) =>
      shop.status !== "disabled" && (part.shopIds === undefined || part.shopIds.includes(shop.id))
    )),
    getModPartInstances(part.id),
  ]);

  const fitTags = (part.fitText ? part.fitText.split(/[,，、;；]+/) : kits.filter((kit) => part.kitIds.includes(kit.id)).map((kit) => kit.name))
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 6);
  const hasModel = canPreviewModPart(part);
  const awaitingDisplayFile = part.license === "display" && !part.processedKey;
  /* 适配机体行：自填文本优先，空才回落 kits；只展示前两组，其余留在授权/详情里 */
  const fitLine = fitTags.slice(0, 2).join("、");

  return (
    <>
      <TopBar title="作品详情" showBack backHref="/mod-parts" className="lm-work-bar">
        {/* 概念图顶栏右侧：分享（⋯ 的更多菜单暂不做，避免空壳按钮） */}
        <ShareWorkButton title={part.title} />
      </TopBar>
      <article className="lm-page lm-work">
        {/* ① 作者行：谁做的 + 简介 + 一键关注 */}
        <div className="lm-work__author-line">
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
              <span className="lm-meta lm-ellipsis-1">原创模型设计</span>
            </span>
          </span>
          {part.authorHandle ? <FollowButton profileUserId={part.authorId} compact /> : null}
        </div>

        {/* ② 大图：一张一张滑，圆点在下面 */}
        <section className="lm-work__gallery" aria-label="作品图片">
          <ModPartPhotos key={part.id} partId={part.id} photos={part.effectPhotos} cover={modPartCover(part)} />
          {!part.effectPhotos.length ? <p className="lm-meta">设计师尚未添加效果图</p> : null}
        </section>

        {/* ③ 标题 / 品类与适配胶囊 / 介绍 */}
        <div className="lm-work__summary lm-col lm-col--loose">
          <h1 className="lm-title">{part.title}</h1>
          {part.category || fitTags.length ? (
            <div className="lm-browse__categories lm-work__tags">
              {part.category ? (
                <Link href={`/build?cat=${encodeURIComponent(part.category)}`} className="lm-chip">{part.category}</Link>
              ) : null}
              {[...new Set(fitTags)].map((tag) => <span key={tag} className="lm-chip">{tag}</span>)}
            </div>
          ) : null}
          {part.intro ? <p className="lm-moddetail__intro">{part.intro}</p> : null}
        </div>

        {/* ④ 3D 体验入口 + 适配机体入口（概念图里的两行） */}
        {hasModel || fitLine ? (
          <div className="lm-work__entries">
            {hasModel ? (
              <Part3DEntry
                partId={part.id}
                placement={part.placement}
                body={part.displayBody}
                poster={part.effectPhotos[0]?.url}
              />
            ) : null}
            {fitLine ? (
              <Link className="lm-work__entry" href={`/build?cat=${encodeURIComponent(part.category ?? "")}`}>
                <span className="lm-work__entry-icon" aria-hidden><IconBuild size={20} strokeWidth={1.7} /></span>
                <span className="lm-work__entry-main">
                  <span className="lm-work__entry-title">适配机体</span>
                  <span className="lm-meta">{fitLine}</span>
                </span>
                <IconChevronRight size={16} aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : null}

        {/* ⑤ 授权档 / 店铺 / 装机实例：都在「作品本身」之后 */}
        {hasModel || shops.length || instances.length ? (
          <div className="lm-work__extras lm-col lm-col--loose">
            {hasModel ? (
              <section className="lm-work__section lm-work__license" aria-label="授权档">
                <h2 className="lm-section-title">授权档</h2>
                <p className="lm-work__license-line">
                  <LicenseBadge license={part.license} />
                  <span>
                    {awaitingDisplayFile ? "展示档暂不可下载。" : modPartLicenseMeta[part.license].desc}
                  </span>
                </p>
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

        {/* ⑥ 评论区 */}
        <PartComments key={part.id} partId={part.id} initialCount={part.commentCount} />
      </article>

      {/* ⑦ 固定互动栏：♡ 赞 / ☆ 收藏 / 💬 评论 + 设计师店铺主按钮（概念图 05 底栏） */}
      <div className="lm-v31-work-actions">
        <div className="lm-v31-work-actions__inner">
          <LikePartButton partId={part.id} initialCount={part.likeCount ?? 0} />
          <FavoritePartButton partId={part.id} iconOnly initialCount={part.favoriteCount ?? 0} />
          <a href="#lm-comments" className="lm-v31-work-actions__icon" aria-label="查看评论">
            <IconComment size={22} strokeWidth={1.8} aria-hidden />
          </a>
          {shops.length ? (
            <a href="#design-shops" className="lm-btn lm-btn--primary">设计师店铺</a>
          ) : (
            <a href="#lm-comments" className="lm-btn lm-btn--primary">评论作品</a>
          )}
        </div>
      </div>
    </>
  );
}
