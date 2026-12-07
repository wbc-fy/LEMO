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
import TopBar from "@/components/ui/TopBar";
import { IconChevronRight, IconShop } from "@/components/ui/Icons";
import BlockButton from "@/features/messages/BlockButton";
import DMButton from "@/features/profile/DMButton";
import FollowButton from "@/features/profile/FollowButton";
import ProfileCoverHeader from "@/features/profile/ProfileCoverHeader";
import ProfileTabs from "@/features/profile/ProfileTabs";
import { listModPartsPage, listShopsByOwner, getPostsByAuthor, getPublicLikes, getUserByHandle } from "@/lib/api";
import { featureFlags, shopPlatformMeta } from "@/lib/config";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function UserProfilePage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [notes, likes, partsPage, shops] = await Promise.all([
    getPostsByAuthor(user.id),
    getPublicLikes(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id) : Promise.resolve([]),
  ]);
  const parts = partsPage?.parts ?? [];

  /* 获赞与收藏：以笔记获赞合计近似（无独立收藏计数）。作品数取改件索引实际条数。 */
  const totalLikes = notes.reduce((sum, p) => sum + (p.likes ?? 0), 0);
  const worksCount = featureFlags.modPartsIndex ? parts.length : null;

  return (
    <>
      <TopBar title="个人主页" showBack />
      <div className="lm-page lm-col lm-profile-page">
        <ProfileCoverHeader
          user={user}
          subtitle={user.bio}
          stats={[
            { label: "作品", value: worksCount },
            { label: "粉丝", value: user.stats.followers },
            { label: "关注", value: user.stats.following ?? 0 },
            { label: "获赞", value: totalLikes },
          ]}
          actions={
            <>
              {/* 本人 → 编辑资料（FollowButton 自带 isSelf 分支）；访客 → 关注 */}
              <FollowButton profileUserId={user.id} />
              <DMButton profileUserId={user.id} />
              <Link href={`/u/${encodeURIComponent(user.handle)}/cabinet`} className="lm-btn lm-btn--secondary">
                展柜
              </Link>
            </>
          }
        />

        {/* 拉黑属于低频/危险操作，按指南 09「拉黑、举报收入更多」放页尾，不占首屏 */}
        <div className="lm-profile-page__more">
          <BlockButton profileUserId={user.id} displayName={user.name} />
        </div>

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
      </div>
    </>
  );
}
