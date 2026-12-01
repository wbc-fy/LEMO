"use client";

import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import { IconShare } from "@/components/ui/Icons";
import DMButton from "@/features/profile/DMButton";
import type { CoverStyle, User } from "@/lib/types";
import { formatCount } from "@/lib/utils";

interface CabinetHeaderProps {
  owner: User;
  mode: "own" | "public";
  banner?: CoverStyle;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  onShare: () => void;
}

export default function CabinetHeader({
  owner,
  mode,
  banner,
  totalBoxes,
  virtualCount,
  setsCount,
  onShare,
}: CabinetHeaderProps) {
  const stats = [
    { label: "实体藏品", value: totalBoxes },
    { label: "虚拟收藏", value: virtualCount },
    { label: "收藏集", value: setsCount },
    { label: "关注者", value: owner.stats.followers },
  ];

  return (
    <section className="lm-v3-identity">
      <div className="lm-v3-identity__banner">
        {banner ? <Cover cover={banner} height="100%" eager /> : null}
        <button type="button" className="lm-icon-btn lm-v3-identity__share" onClick={onShare} aria-label="分享展柜" title="分享展柜">
          <IconShare size={20} />
        </button>
      </div>
      <div className="lm-v3-identity__lift">
        <div className="lm-v3-identity__portrait">
          <AvatarLink handle={owner.handle} name={owner.name} cover={owner.avatar} size={80} artSize={36} />
        </div>
        <div className="lm-v3-identity__actions">
          {mode === "own" ? (
            <Link href="/me/edit" className="lm-btn lm-btn--secondary lm-btn--sm lm-v3-identity__edit">编辑资料</Link>
          ) : (
            <>
              <DMButton profileUserId={owner.id} />
              <Link href={`/u/${encodeURIComponent(owner.handle)}`} className="lm-btn lm-btn--secondary lm-btn--sm lm-v3-identity__edit">查看主页</Link>
            </>
          )}
        </div>
      </div>
      <div className="lm-v3-identity__name">
        <h1 className="lm-title">{owner.name}</h1>
        {owner.official ? <span className="lm-badge lm-badge--verify">已认证</span> : null}
      </div>
      <p className="lm-meta">LEMO号：{owner.handle}</p>
      <dl className="lm-v3-stats">
        {stats.map(({ label, value }) => (
          <div key={label} className="lm-v3-stats__item">
            <dt>{label}</dt>
            <dd>{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
      {owner.bio ? <p className="lm-v3-identity__bio">{owner.bio}</p> : null}
    </section>
  );
}
