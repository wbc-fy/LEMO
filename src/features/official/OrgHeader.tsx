/**
 * 官方主页头部（指南 07 / 规范 §05.3）
 * 版式对齐概念图：16:9 封面 → 深色圆形头像（机构名首字）压封面下缘 →
 * 名称/身份 + 两列真实计数（动态/公告）→ 简介 → 认证说明收纳。
 * 机构没有头像字段/官网页/关注者数据时不伪造，计数只用真实值。
 */
import type { FC } from "react";
import Cover from "@/components/ui/Cover";
import { IconFactory, IconGlobe, IconPalette, IconShop, IconTent, type IconProps } from "@/components/ui/Icons";
import { UnverifiedBadge, VerifyBadge } from "@/components/ui/Badges";
import { orgKindMeta } from "@/lib/config";
import type { Organization } from "@/lib/types";

/** 机构类型图形：config.orgKindMeta 里的 emoji 继续当语义键（数据零改动） */
const ORG_KIND_ART: Record<string, FC<IconProps>> = {
  "🏭": IconFactory, // 厂商
  "🏪": IconShop, // 店铺
  "🎨": IconPalette, // 工作室
  "🎪": IconTent, // 活动机构
};

export default function OrgHeader({
  org,
  postCount,
}: {
  org: Organization;
  /** 动态条数（真实计数） */
  postCount?: number;
}) {
  if (!org) return null;
  const kind = orgKindMeta[org.kind] ?? { label: "官方账号", icon: "" };
  const KindIcon = ORG_KIND_ART[kind.icon] ?? IconGlobe;
  const noticeCount = org.announcements?.length ?? 0;
  /* 机构无头像字段：概念图是深色圆 + 名称首字，这里同法承托，不伪造图片 */
  const initial = org.name.trim().charAt(0) || "乐";

  return (
    <header className="lm-official__head">
      <Cover cover={org.cover} ratio="16-9" artSize={56} rounded />
      <div className="lm-official__identity">
        <span className="lm-official__avatar" aria-hidden>
          {initial}
        </span>
        <div className="lm-official__who">
          <h1 className="lm-official__name lm-ellipsis-1">{org.name}</h1>
          <span className="lm-official__kind">
            <KindIcon size={13} strokeWidth={1.8} />
            <span>{kind.label}</span>
            <span aria-hidden>·</span>
            <span>官方账号</span>
          </span>
        </div>
        <span className="lm-official__badge">{org.verified ? <VerifyBadge kind={org.kind} /> : <UnverifiedBadge />}</span>
      </div>

      {/* 两列真实计数（概念图位：动态 / 关注者；关注者数据未接入，用公告数占同版式位） */}
      <div className="lm-official__stats" role="group" aria-label="账号数据">
        {postCount !== undefined ? (
          <div className="lm-official__stat">
            <span className="lm-official__stat-value">{postCount}</span>
            <span className="lm-official__stat-label">动态</span>
          </div>
        ) : null}
        <div className="lm-official__stat">
          <span className="lm-official__stat-value">{noticeCount}</span>
          <span className="lm-official__stat-label">公告</span>
        </div>
      </div>

      <p className="lm-official__intro">{org.intro}</p>
      {/* 认证解释：点开才展开，不占首屏；认证是身份核验，不是质量担保（规范 §05.3） */}
      <details className="lm-official__verify">
        <summary>认证说明与来源</summary>
        <p>
          {org.verified
            ? "该机构已通过人工身份核验（营业执照/品牌授权等资料由运营审核）。认证只代表身份真实，不构成对商品或服务的质量担保，站内不提供交易担保。"
            : "该机构尚未通过身份核验，资料由账号自行填写；涉及交易请自行核实来源。"}
        </p>
      </details>
    </header>
  );
}
