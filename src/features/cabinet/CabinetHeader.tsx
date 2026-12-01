"use client";

import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import FollowButton from "@/features/profile/FollowButton";
import { useAuth } from "@/features/auth/useAuth";
import type { CoverStyle, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

export default function CabinetHeader({
  owner,
  mode,
  banner,
  totalBoxes,
  virtualCount,
  setsCount,
  worksCount,
  totalLikes,
}: {
  owner: User;
  mode: "own" | "public";
  banner?: CoverStyle;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  worksCount?: number;
  totalLikes?: number;
}) {
  const { user } = useAuth();
  const stats = mode === "own" ? [
    { label: "实体收藏", value: totalBoxes },
    { label: "虚拟收藏", value: virtualCount },
    { label: "粉丝", value: owner.stats.followers },
    { label: totalLikes === undefined ? "收藏集" : "笔记获赞", value: totalLikes ?? setsCount },
  ] : [
    { label: worksCount === undefined ? "实体收藏" : "作品", value: worksCount ?? totalBoxes },
    { label: "粉丝", value: owner.stats.followers },
    { label: "关注", value: owner.stats.following },
    { label: "笔记获赞", value: totalLikes },
  ];

  return (
    <section className="lm-v31-cabinet-head">
      {mode === "public" && banner ? (
        <div className="lm-v31-profile-banner" aria-hidden><Cover cover={banner} height="100%" eager /></div>
      ) : null}
      <div className="lm-v31-profile-person">
        <AvatarLink handle={owner.handle} name={owner.name} cover={owner.avatar} size={64} artSize={30} />
        <div className="lm-v31-profile-person__text">
          <h1 className="lm-title">{owner.name}</h1>
          {owner.official ? <span className="lm-badge lm-badge--verify">已认证</span> : null}
          <p className="lm-meta">LEMO 号：{owner.handle}</p>
        </div>
        {mode === "own" ? (
          <Link href="/me/edit" className="lm-btn lm-btn--secondary lm-btn--sm lm-v31-pill">编辑资料</Link>
        ) : (
          user?.id === owner.id ? null : <FollowButton profileUserId={owner.id} />
        )}
      </div>
      {owner.bio ? <p className="lm-v3-identity__bio">{owner.bio}</p> : null}
      <dl className="lm-v3-stats">
        {stats.map(({ label, value }) => (
          <div key={label} className="lm-v3-stats__item">
            <dt>{label}</dt>
            <dd>{value === undefined ? "—" : formatCount(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
