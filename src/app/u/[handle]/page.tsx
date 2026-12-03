/**
 * 玩家公开主页（路由 /u/[handle]，向小红书看齐）
 * 结构：资料头（头像/昵称/LEMO号/简介/数据行/关注按钮）+「笔记 / 喜欢」标签瀑布流。
 * 展柜不在本页（也不在本页数据行里链过去）：公开展柜是独立路由 /u/[handle]/cabinet，
 * 由展柜页的「分享」按钮产出链接；自己的展柜管理入口在 /cabinet。
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { VerifyBadge } from "@/components/ui/Badges";
import BlockButton from "@/features/messages/BlockButton";
import DMButton from "@/features/profile/DMButton";
import FollowButton from "@/features/profile/FollowButton";
import ProfileTabs from "@/features/profile/ProfileTabs";
import { listModPartsPage, listShopsByOwner, getPostsByAuthor, getPublicLikes, getUserByHandle } from "@/lib/api";
import { featureFlags } from "@/lib/config";
import { formatCount } from "@/lib/utils";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function UserProfilePage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  /* TA 的笔记与公开喜欢（并行取数）；M0-b：改件索引第三路（flag 门控，
     关闭时不请求、不传数据 → ProfileTabs 自然不出第三个 tab，零回归）。
     B3：改件/店铺改服务端按作者筛选（旧版拉全目录客户端过滤退役） */
  const [notes, likes, partsPage, shops] = await Promise.all([
    getPostsByAuthor(user.id),
    getPublicLikes(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id) : Promise.resolve([]),
  ]);
  const parts = partsPage?.parts ?? [];

  /* 获赞与收藏总数：以笔记获赞合计近似（mock 无独立收藏计数） */
  const totalLikes = notes.reduce((sum, p) => sum + (p.likes ?? 0), 0);

  return (
    <>
      <TopBar title={user.name} showBack />
      <div className="lm-page" style={{ maxWidth: 960 }}>
        {/* ---- 资料头（小红书式：白底面板） ---- */}
        <section className="lm-panel" style={{ padding: 20, marginBottom: 16 }}>
          <div className="lm-row" style={{ gap: 16, alignItems: "flex-start" }}>
            <div style={{ width: 72, height: 72, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
              <Cover cover={user.avatar} height={72} artSize={34} />
            </div>
            <div className="lm-col" style={{ gap: 4, minWidth: 0, flex: 1 }}>
              <div className="lm-row" style={{ gap: 6 }}>
                <span style={{ fontSize: 20, fontWeight: 700 }}>{user.name}</span>
                {/* 官方认证徽章读 official（与邮箱验证 verified 解耦）；
                    统一用 VerifyBadge，与 /me、展柜头同一枚，不再各处自拼 lm-badge--info */}
                {user.official ? <VerifyBadge /> : null}
              </div>
              <span className="lm-meta">LEMO号：{user.handle}</span>
              {/* 性别·地区（批次10；「保密」与缺省不渲染，有值才拼「女 · 杭州」） */}
              {(user.gender && user.gender !== "保密") || user.region ? (
                <span className="lm-meta">
                  {[user.gender && user.gender !== "保密" ? user.gender : "", user.region ?? ""].filter(Boolean).join(" · ")}
                </span>
              ) : null}
              {user.bio ? <span className="lm-muted" style={{ fontSize: 13 }}>{user.bio}</span> : null}
            </div>
            {/* 操作列（批次12：私信+拉黑随关注按钮下排，三者均 client 岛；
                DMButton/BlockButton 对 isSelf 返回 null——本人主页仍只剩「编辑资料」，
                flag=false 时两按钮整体消失=Q4 可摘除验收） */}
            <div className="lm-col" style={{ gap: 6, flex: "none" }}>
              <FollowButton profileUserId={user.id} />
              <div className="lm-row" style={{ gap: 6 }}>
                <DMButton profileUserId={user.id} />
                <BlockButton profileUserId={user.id} displayName={user.name} />
              </div>
            </div>
          </div>
          {/* 数据行：关注 / 粉丝 / 获赞与收藏（小红书式横向排布）+ 右端公开展柜入口。
              三项 flex:none + 整行 wrap：宁可让入口自己掉一行，也不把"获赞与收藏 2"挤成两行 */}
          <div className="lm-row" style={{ gap: 24, marginTop: 16, flexWrap: "wrap" }}>
            <span className="lm-meta" style={{ flex: "none" }}>
              关注 <b style={{ color: "var(--lemo-text)", fontSize: 15 }}>{formatCount(user.stats.following ?? 0)}</b>
            </span>
            <span className="lm-meta" style={{ flex: "none" }}>
              粉丝 <b style={{ color: "var(--lemo-text)", fontSize: 15 }}>{formatCount(user.stats.followers)}</b>
            </span>
            <span className="lm-meta" style={{ flex: "none" }}>
              获赞与收藏 <b style={{ color: "var(--lemo-text)", fontSize: 15 }}>{formatCount(totalLikes)}</b>
            </span>
            {/* 展柜与笔记是两件事（公开展柜 = /u/<handle>/cabinet，分享链接的同一落点）。
                文案不带「TA」：自己看自己的主页时「TA 的展柜」很别扭，统一叫「展柜」 */}
            <Link
              href={`/u/${user.handle}/cabinet`}
              className="lm-meta"
              style={{ color: "var(--lemo-primary)", marginLeft: "auto", flex: "none" }}
            >
              展柜 ›
            </Link>
          </div>
        </section>

        {/* ---- 笔记 / 喜欢（/ 改件 M0-b flag 门控）标签瀑布流 ---- */}
        <ProfileTabs notes={notes} likes={likes} parts={parts} shops={shops} />
      </div>
    </>
  );
}
