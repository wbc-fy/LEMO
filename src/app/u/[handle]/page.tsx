/**
 * 玩家公开主页（路由 /u/[handle]）——按 V3.1 指南 09 概念图 1:1 复刻。
 *
 * 结构（自上而下，与概念图一致）：
 *   封面 + 头像 / 昵称 / LEMO号 / 认证
 *   → 简介
 *   → 作品 / 粉丝 / 关注 / 获赞（真实统计）
 *   → 关注 · 私信 · 展柜（三颗动作按钮；作者本人是「编辑资料」）
 *   → 设计师店铺（按平台列出购买渠道）
 *   → 设计作品 / 笔记 / 喜欢 + 全部作品 / 3D / 图文 筛选
 *
 * 三态（指南 09 验收）：本人 = 编辑资料；访客 = 关注 + 私信 + 拉黑收进更多；
 *   游客 = 关注按钮引导登录。私有内容只在本人视角出现（喜欢面板按公开设置）。
 */
import { capabilities } from "@/lib/edition/capabilities";
import { publicCabinetOwner } from "@/lib/api/cabinet/public-owner";
import { sharedAccount } from "@/lib/api/core/site-routing";
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { IconChevronRight } from "@/components/ui/Icons";
import BlockButton from "@/features/messages/BlockButton";
import DMButton from "@/features/profile/DMButton";
import FollowButton from "@/features/profile/FollowButton";
import ProfileCoverHeader from "@/features/profile/ProfileCoverHeader";
import ProfileTabs from "@/features/profile/ProfileTabs";
import { getAuthorPage, getAuthorHighlight, getAuthorSummary } from "@/lib/api/posts/authorStats";
import { getOwnedModelsPage, listModPartsPage, listShopsByOwner, getUserByHandle } from "@/lib/api";
import { getProfileRegion } from "@/lib/api/profileRegion";
import { featureFlags } from "@/lib/config";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function UserProfilePage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const cabinetId = sharedAccount ? (await publicCabinetOwner(handle).catch(() => undefined))?.id : user.id;
  const [notes, likes, summary, partsPage, shops, cabinet, ipRegion] = await Promise.all([
    !capabilities.socialProfile ? null : getAuthorPage(user.id, "notes").catch(() => null),
    !capabilities.socialProfile ? null : getAuthorPage(user.id, "likes").catch(() => null),
    !capabilities.socialProfile ? null : getAuthorSummary(user.id).catch(() => null),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id) : Promise.resolve([]),
    cabinetId ? getOwnedModelsPage(cabinetId, 1, 8, {}, true).catch(() => null) : null,
    getProfileRegion(user.id),
  ]);
  const parts = partsPage?.parts ?? [];

  /* 只从公开、非广告、有照片的笔记中选取代表作。 */
  const highlight = summary?.highlight
    ? await getAuthorHighlight(user.id, summary.highlight, notes?.items ?? []).catch(() => undefined)
    : undefined;
  const samples = cabinet?.items.filter(item => item.ownerId === cabinetId && item.cover?.url).slice(0, 3) ?? [];
  const cabinetHref = "/u/" + encodeURIComponent(user.handle) + "/cabinet";

  return (
    <>
      <TopBar title="个人主页" showBack />
      <div className="lm-page lm-col lm-profile-page">
        <ProfileCoverHeader
          user={user}
          ipRegion={ipRegion}
          subtitle={user.bio}
          stats={!capabilities.socialProfile ? [] : [
            { label: "笔记", value: summary?.total ?? notes?.total ?? null },
            { label: "粉丝", value: user.stats.followers },
            { label: "关注", value: user.stats.following ?? 0 },
            { label: "获赞", value: summary?.likes ?? null },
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

        {capabilities.socialProfile && <div id="profile-parts">
          <ProfileTabs key={user.id} author={user.id}
            notes={notes?.items ?? []} noteTotal={notes?.total ?? null}
            likes={likes?.items ?? []} likeTotal={likes?.total ?? null}
            parts={parts} shops={shops} official={user.official} />
        </div>}
        <div className="lm-profile-page__more">
          <BlockButton profileUserId={user.id} displayName={user.name} />
        </div>
      </div>
    </>
  );
}
