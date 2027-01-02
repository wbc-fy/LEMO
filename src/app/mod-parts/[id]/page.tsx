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
import { capabilities } from "@/lib/edition/capabilities";
import ClaimLink from "@/features/copyright/ClaimLink";
import DesignerBadges from "@/features/modparts/DesignerBadges";
import Link from "next/link";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import { LicenseBadge, VerifyBadge } from "@/components/ui/Badges";
import { tagHref } from "@/lib/siteTags";
import CollectionTagLinks from "@/features/cabinet/CollectionTagLinks";
import { KitEntries } from "@/features/modparts/KitMarket";
import { IconComment, IconHeart, IconShare } from "@/components/ui/Icons";
import { ModPartDownload, ModPartShops } from "@/features/modparts/ModPartActions";
import ModPartPhotos from "@/features/modparts/ModPartPhotos";
import Part3DEntry from "@/features/modparts/Part3DEntry";
import DiscussionLink from "@/features/feed/DiscussionLink";
import ThreadSection from "@/features/feed/ThreadSection";
import ShareWorkButton from "@/features/modparts/ShareWorkButton";
import FavoritePartButton from "@/features/modparts/FavoritePartButton";
import LikePartButton from "@/features/modparts/LikePartButton";
import FollowButton from "@/features/profile/FollowButton";
import { modPartCover } from "@/lib/modPartCover";
import { PartInstances, PairedInstances } from "@/features/modparts/PartInstances";
import { catalogAccess } from "@/lib/edition/access";
import { getModPartInstances } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { getModPartPublic, listShopsByOwner } from "@/lib/api/modparts";
import { apiConfig, featureFlags, modPartLicenseMeta } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { PartBuyButton, PartBuyEntry } from "@/features/modparts/PartBuyEntry";

const loadPart = cache(async (id: string) => getModPartPublic(id));

/** 商品链接的展示域名（解析失败返回空串，副标题回落到「站外购买页」） */
function buyHostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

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
    kitsByIds(part.kitIds).catch(() => []),
    listShopsByOwner(part.authorId).then((items) => items.filter((shop) =>
      shop.status !== "disabled" && (part.shopIds === undefined || part.shopIds.includes(shop.id))
    )),
    catalogAccess.instancesRequireSession ? [] : getModPartInstances(part.id, apiConfig.backend !== "mock").catch(() => null),
  ]);

  const demo = part.effectPhotos[0]?.url.startsWith("/demo-parts/");
  const hasModel = !part.rightsPaused && canPreviewModPart(part);
  const buyLink = (part.buyUrl ?? "").trim();
  const awaitingDisplayFile = part.license === "display" && !part.processedKey;
  const siteRefs = catalogAccess.siteReferences(part.kitIds);
  const linkedKits = kits.filter(kit => part.kitIds.includes(kit.id));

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
              <DesignerBadges owner={part.authorId} compact />
            </span>
          </span>
          {part.authorHandle ? <FollowButton profileUserId={part.authorId} compact /> : null}
        </div>

        {/* ② 大图：一张一张滑，圆点在下面 */}
        {part.effectPhotos.length > 0 && (
          <section className="lm-work__gallery" aria-label="作品图片">
            <ModPartPhotos key={part.id} partId={part.id} photos={part.effectPhotos} cover={modPartCover(part)} />
            {demo && <span className="lm-part-demo">AI 示意</span>}
          </section>
        )}

        {/* ③ 标题 / 品类与适配胶囊 / 介绍 */}
        <div className="lm-work__summary lm-col lm-col--loose">
          <h1 className="lm-title">{part.title}</h1>
          <Link className="lm-note-view__tag" href={tagHref("part", part.id)}>{!capabilities.communityPosts ? "查看相关藏品" : "查看相关帖子和藏品"} →</Link>
          <div className="lm-work-info">
            {part.category && <span>{part.category}</span>}
            <span>{hasModel ? "3D 体验" : "图文展示"}</span>
            {!part.effectPhotos.length && <span>暂无效果图</span>}
          </div>
          {part.intro ? <p className="lm-moddetail__intro">{part.intro}</p> : null}
        </div>

        {/* ④ 3D 体验入口 + 适配机体入口（概念图里的两行） */}
        {hasModel || siteRefs.length || linkedKits.length || part.fitScopes?.length || part.fitText || buyLink ? (
          <div className="lm-work__entries">
            {hasModel ? (
              <Part3DEntry
                partId={part.id}
                placement={part.placement}
                body={part.displayBody}
                poster={part.effectPhotos[0]?.url}
              />
            ) : null}
            {siteRefs.length > 0 && <CollectionTagLinks model={{id:part.id,modPartIds:siteRefs}} />}
            {linkedKits.length || part.fitScopes?.length || part.fitText ? <KitEntries kits={linkedKits} fitScopes={part.fitScopes} fitText={part.fitText} /> : null}
            {buyLink ? (
              <PartBuyEntry
                partId={part.id}
                url={buyLink}
                label={part.buyLabel}
                host={buyHostOf(buyLink)}
              />
            ) : null}
          </div>
        ) : null}

        {/* ⑤ 授权档 / 店铺 / 装机实例：都在「作品本身」之后 */}
        <ClaimLink kind="mod_parts" target={part.id}/>
        <Link className="lm-product-link" href="/copyright/rules#download">改件使用许可</Link>
        {hasModel || part.rightsPaused || shops.length || !instances || instances.length || catalogAccess.instancesRequireSession ? (
          <div className="lm-work__extras lm-col lm-col--loose">
            {hasModel || part.rightsPaused ? (
              <section className="lm-work__section lm-work__license" aria-label="授权档">
                <h2 className="lm-section-title">授权档</h2>
                <p className="lm-work__license-line">
                  <LicenseBadge license={part.license} />
                  <span>
                    {awaitingDisplayFile ? "展示档暂不可下载。" : modPartLicenseMeta[part.license].desc}
                  </span>
                </p>
                <p className="lm-meta">{part.license==="online"?"仅限在线查看。":part.usageGrant==="remix"?"可个人打印和非商用改作。":part.usageGrant==="print"?"仅允许个人打印。":"作者尚未补充用途授权，请先征得许可。"}未经另行授权不得商用、转售或再分发。</p>
                {part.rightsPaused?<p role="status">版权复核中，已暂停预览和下载。</p>:<ModPartDownload partId={part.id} license={part.license} processedKey={part.processedKey} />}

              </section>
            ) : null}
            {shops.length ? (
              <div id="design-shops" className="lm-work__section">
                <ModPartShops partId={part.id} shops={shops} />
              </div>
            ) : null}
            {catalogAccess.instancesRequireSession ? <PairedInstances id={part.id} /> : instances ? <PartInstances instances={instances} /> :
              <p role="alert">玩家装机实例暂不可用 <a className="lm-product-link" href={"/mod-parts/"+encodeURIComponent(part.id)}>重试</a></p>}
          </div>
        ) : null}

        {/* ⑥ 评论区 */}
        {demo ? (
          <section id="lm-comments" className="lm-cmt" aria-label="评论">
            <p className="lm-meta">这是本地演示作品，暂不开放评论。</p>
          </section>
        ) : part.status === "published" && (
          <ThreadSection key={part.id} target="mod_part" postId={part.id} postAuthorId={part.authorId} />
        )}
      </article>

      {/* ⑦ 固定互动栏：♡ 赞 / ☆ 收藏 / 💬 评论 + 设计师店铺主按钮（概念图 05 底栏） */}
      <div className="lm-v31-work-actions">
        <div className="lm-v31-work-actions__inner">
          <LikePartButton partId={part.id} initialCount={part.likeCount ?? 0} />
          <FavoritePartButton partId={part.id} iconOnly initialCount={part.favoriteCount ?? 0} />
          <DiscussionLink className="lm-v31-work-actions__icon" label="查看评论">
            <IconComment size={22} strokeWidth={1.8} aria-hidden />
          </DiscussionLink>
          {buyLink ? (
            <PartBuyButton partId={part.id} url={buyLink} />
          ) : shops.length ? (
            <a href="#design-shops" className="lm-btn lm-btn--primary">设计师店铺</a>
          ) : demo ? (
            <Link href="/mod-parts" className="lm-btn lm-btn--primary">更多改件</Link>
          ) : (
            <DiscussionLink className="lm-btn lm-btn--primary">{!capabilities.reply ? "查看评论" : "评论作品"}</DiscussionLink>
          )}
        </div>
      </div>
    </>
  );
}
