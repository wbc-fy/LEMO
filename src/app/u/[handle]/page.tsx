/**
 * 玩家公开主页（路由 /u/[handle]）——按 V3.1 指南 09 概念图 1:1 复刻。
 *
 * 结构（自上而下，与概念图一致）：
 *   封面 + 头像 / 昵称 / LEMO号 / 认证
 *   → 简介
 *   → 作品 / 粉丝 / 关注 / 获赞（真实统计）
 *   → 关注 · 私信 · 展柜（三颗动作按钮；作者本人是「编辑资料」）
 *   → 设计师店铺（有店铺才出现的轻量入口行）
 *   → 设计作品 / 笔记 / 喜欢 + 全部作品 / 3D / 图文 筛选
 *
 * 三态（指南 09 验收）：本人 = 编辑资料；访客 = 关注 + 私信 + 拉黑收进更多；
 *   游客 = 关注按钮引导登录。私有内容只在本人视角出现（喜欢面板按公开设置）。
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { IconChevronRight, IconShop } from "@/components/ui/Icons";
import BlockButton from "@/features/messages/BlockButton";
import DMButton from "@/features/profile/DMButton";
import FollowButton from "@/features/profile/FollowButton";
import ProfileCoverHeader from "@/features/profile/ProfileCoverHeader";
import ProfileTabs from "@/features/profile/ProfileTabs";
import { getOwnedModelsPage, listModPartsPage, listShopsByOwner, getPostsByAuthor, getPublicLikes, getUserByHandle } from "@/lib/api";
import { featureFlags, shopPlatformMeta } from "@/lib/config";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function UserProfilePage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [notes, likes, partsPage, shops, cabinet] = await Promise.all([
    getPostsByAuthor(user.id),
    getPublicLikes(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id) : Promise.resolve([]),
    getOwnedModelsPage(user.id, 1, 8).catch(() => null),
  ]);
  const parts = partsPage?.parts ?? [];

  /* 只从公开、非广告、有照片的笔记中选取代表作。 */
  const totalLikes = notes.reduce((sum, p) => sum + (p.likes ?? 0), 0);
  const highlight = notes.filter(note => !note.isAd && note.covers?.[0]?.url)
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0];
  const samples = cabinet?.items.filter(item => item.ownerId === user.id && item.cover?.url).slice(0, 3) ?? [];
  const cabinetHref = "/u/" + encodeURIComponent(user.handle) + "/cabinet";

  return (
    <>
      <TopBar title="个人主页" showBack />
      <div className="lm-page lm-col lm-profile-page">
        <ProfileCoverHeader
          user={user}
          subtitle={user.bio}
          stats={[
            { label: "笔记", value: notes.length },
            { label: "粉丝", value: user.stats.followers },
            { label: "关注", value: user.stats.following ?? 0 },
            { label: "获赞", value: totalLikes },
          ]}
          actions={
            <>
              {/* 本人 → 编辑资料（FollowButton 自带 isSelf 分支）；访客 → 关注 */}
              <FollowButton profileUserId={user.id} />
              <DMButton profileUserId={user.id} />
              <Link href={cabinetHref} className="lm-btn lm-btn--secondary">
                展柜
              </Link>
            </>
          }
        />

        {highlight && (
          <Link className="lm-profile-feature" href={"/posts/" + encodeURIComponent(highlight.id)}>
            <div className="lm-profile-feature__copy">
              <span>高赞笔记</span>
              <strong className="lm-ellipsis-2">{highlight.title}</strong>
              <small className="lm-meta">{highlight.likes ?? 0} 人赞过</small>
            </div>
            <Cover cover={highlight.covers[0]} ratio="1-1" eager />
          </Link>
        )}
        {samples.length > 0 && (
          <Link className="lm-profile-shelf" href={cabinetHref}>
            <strong>公开展柜</strong>
            <div>
              {samples.map(item => <Cover key={item.id} cover={item.cover} ratio="1-1" />)}
            </div>
            <IconChevronRight size={16} aria-hidden />
          </Link>
        )}

        {/* 设计师店铺：有店铺才渲染（无店铺不占位，指南 09 异常与边界） */}
        {featureFlags.modPartsIndex && shops.length > 0 ? (
          <Link href="#profile-parts" className="lm-cover-head__row">
            <span className="lm-cover-head__row-icon" aria-hidden><IconShop size={20} strokeWidth={1.7} /></span>
            <span className="lm-cover-head__row-main">
              <span className="lm-cover-head__row-title">设计师店铺</span>
              <span className="lm-meta">
                {shops.length === 1
                  ? `${shops[0].label || shopPlatformMeta[shops[0].platform].label} · 实体改件与购买渠道`
                  : `${shops.length} 个购买渠道 · 实体改件`}
              </span>
            </span>
            <IconChevronRight size={16} aria-hidden />
          </Link>
        ) : null}

        <div id="profile-parts">
          <ProfileTabs notes={notes} likes={likes} parts={parts} shops={shops} official={user.official} />
        </div>
        <div className="lm-profile-page__more">
          <BlockButton profileUserId={user.id} displayName={user.name} />
        </div>
      </div>
    </>
  );
}
