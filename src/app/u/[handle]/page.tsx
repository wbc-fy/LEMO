import Link from "next/link";
import { notFound } from "next/navigation";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { IconCabinet, IconChevronRight } from "@/components/ui/Icons";
import BlockButton from "@/features/messages/BlockButton";
import { modPartCover } from "@/features/modparts/ModPartCard";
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

  const [notes, likes, partsPage, shops] = await Promise.all([
    getPostsByAuthor(user.id),
    getPublicLikes(user.id),
    featureFlags.modPartsIndex ? listModPartsPage({ authorId: user.id, perPage: 50 }) : Promise.resolve(null),
    featureFlags.modPartsIndex ? listShopsByOwner(user.id).then((items) => items.filter((shop) => shop.status !== "disabled")) : Promise.resolve([]),
  ]);
  const parts = partsPage?.parts ?? [];
  const firstPhotoPart = parts.find((part) => part.effectPhotos[0]?.url);
  const banner = firstPhotoPart
    ? modPartCover(firstPhotoPart)
    : notes.flatMap((post) => post.covers).find((cover) => cover?.url);
  const details = [user.gender && user.gender !== "保密" ? user.gender : "", user.region].filter(Boolean);
  const stats = [
    { label: "笔记", value: user.stats.posts },
    { label: "关注者", value: user.stats.followers },
    { label: "关注", value: user.stats.following },
    { label: "笔记获赞", value: notes.reduce((sum, post) => sum + (post.likes ?? 0), 0) },
  ];

  return (
    <>
      <TopBar title={user.name} showBack />
      <div className="lm-page lm-v3-profile">
        <section className="lm-v3-identity">
          <div className="lm-v3-identity__banner" aria-hidden>
            {banner ? <Cover cover={banner} height="100%" eager /> : null}
          </div>
          <div className="lm-v3-identity__lift">
            <div className="lm-v3-identity__portrait" aria-hidden>
              <Cover cover={user.avatar} ratio="1-1" artSize={36} />
            </div>
            <div className="lm-v3-identity__actions">
              <FollowButton profileUserId={user.id} />
              <DMButton profileUserId={user.id} />
              <BlockButton profileUserId={user.id} displayName={user.name} />
            </div>
          </div>
          <div className="lm-v3-identity__name">
            <h1 className="lm-title">{user.name}</h1>
            {user.official ? <span className="lm-badge lm-badge--verify">已认证</span> : null}
          </div>
          <p className="lm-meta">LEMO号：{user.handle}</p>
          {details.length > 0 ? <p className="lm-meta">{details.join(" · ")}</p> : null}
          <dl className="lm-v3-stats">
            {stats.map(({ label, value }) => (
              <div key={label} className="lm-v3-stats__item">
                <dt>{label}</dt>
                <dd>{formatCount(value)}</dd>
              </div>
            ))}
          </dl>
          {user.bio ? <p className="lm-v3-identity__bio">{user.bio}</p> : null}
          <Link href={`/u/${encodeURIComponent(user.handle)}/cabinet`} className="lm-v3-profile__cabinet-link">
            <IconCabinet size={18} aria-hidden />
            展柜
            <IconChevronRight size={15} aria-hidden />
          </Link>
        </section>
        <ProfileTabs notes={notes} likes={likes} parts={parts} shops={shops} />
      </div>
    </>
  );
}
