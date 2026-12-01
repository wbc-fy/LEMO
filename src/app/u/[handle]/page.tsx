import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { IconChevronRight, IconShop } from "@/components/ui/Icons";
import { modPartCover } from "@/features/modparts/ModPartCard";
import DMButton from "@/features/profile/DMButton";
import FollowButton from "@/features/profile/FollowButton";
import ProfileTabs from "@/features/profile/ProfileTabs";
import ProfileMore from "@/features/profile/ProfileMore";
import ProfileShare from "@/features/profile/ProfileShare";
import { listShopsByOwner, getPostsByAuthor, getPublicLikes, getUserByHandle } from "@/lib/api";
import { listModPartsPage } from "@/lib/api/modparts";
import { featureFlags, shopPlatformMeta } from "@/lib/config";
import { formatCount } from "@/lib/utils";

interface Props {
  params: Promise<{ handle: string }>;
}

export default async function UserProfilePage({ params }: Props) {
  const { handle } = await params;
  const user = await getUserByHandle(handle);
  if (!user) notFound();

  const [notes, likes, works, shops] = await Promise.all([
    getPostsByAuthor(user.id),
    getPublicLikes(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id).then((items) => items.filter((shop) => shop.status !== "disabled")) : Promise.resolve([]),
  ]);
  const firstPhotoPart = works?.parts.find((part) => part.effectPhotos[0]?.url);
  const banner = firstPhotoPart ? modPartCover(firstPhotoPart) : notes.flatMap((post) => post.covers).find((cover) => cover?.url);
  const details = [user.gender && user.gender !== "保密" ? user.gender : "", user.region].filter(Boolean);
  const stats = [
    { label: works?.totalItems ? "作品" : "笔记", value: works?.totalItems || user.stats.posts },
    { label: "粉丝", value: user.stats.followers },
    { label: "关注", value: user.stats.following },
    { label: "笔记获赞", value: notes.reduce((sum, post) => sum + (post.likes ?? 0), 0) },
  ];
  const cabinetHref = `/u/${encodeURIComponent(user.handle)}/cabinet`;

  return (
    <>
      <TopBar title="个人主页" showBack>
        <ProfileShare label="分享个人主页" />
        <ProfileMore ownerId={user.id} name={user.name} />
      </TopBar>
      <div className="lm-page lm-v3-profile lm-v31-public-profile">
        <section className="lm-v31-cabinet-head">
          {banner ? <div className="lm-v31-profile-banner" aria-hidden><Cover cover={banner} height="100%" eager /></div> : null}
          <div className="lm-v31-profile-person">
            <div className="lm-v31-profile-avatar" aria-hidden><Cover cover={user.avatar} ratio="1-1" artSize={30} /></div>
            <div className="lm-v31-profile-person__text">
              <h1 className="lm-title">{user.name}</h1>
              {user.official ? <span className="lm-badge lm-badge--verify">已认证</span> : null}
              <p className="lm-meta">LEMO 号：{user.handle}</p>
              {details.length > 0 ? <p className="lm-meta">{details.join(" · ")}</p> : null}
            </div>
          </div>
          {user.bio ? <p className="lm-v3-identity__bio">{user.bio}</p> : null}
          <dl className="lm-v3-stats">
            {stats.map(({ label, value }) => (
              <div key={label} className="lm-v3-stats__item">
                <dt>{label}</dt>
                <dd>{formatCount(value)}</dd>
              </div>
            ))}
          </dl>
          <div className="lm-v31-profile-actions">
            <FollowButton profileUserId={user.id} />
            <DMButton profileUserId={user.id} />
            <Link href={cabinetHref} className="lm-btn lm-btn--secondary">展柜</Link>
          </div>
          {shops.length ? (
            <details className="lm-v31-shop">
              <summary className="lm-v31-shop__head">
                <span className="lm-v31-row-icon"><IconShop size={18} aria-hidden /></span>
                <span><b>设计师店铺</b><small>购买渠道 · 站外链接</small></span>
                <IconChevronRight size={16} aria-hidden />
              </summary>
              {shops.map((shop) => (
                <a key={shop.id} className="lm-list-item" href={shop.url} target="_blank" rel="noopener noreferrer">
                  {shop.label || shopPlatformMeta[shop.platform].label}
                  <span className="lm-meta">新窗口打开</span>
                </a>
              ))}
            </details>
          ) : null}
        </section>
        <ProfileTabs authorId={user.id} notes={notes} likes={likes} works={works} />
      </div>
    </>
  );
}
