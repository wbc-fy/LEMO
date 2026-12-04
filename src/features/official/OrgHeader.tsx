/**
 * 官方主页头部（指南 07 / 规范 §05.3）
 * - 封面 + 机构头像（无头像字段时用机构类型图形，不伪造图片）
 * - 名称、身份类型、认证徽章；认证=身份核验、非质量担保（可展开说明）
 * - 简介与真实计数（动态/公告）；没有的数据不显示，不写假数字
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

export default function OrgHeader({ org, postCount }: { org: Organization; /** 动态条数（真实计数） */ postCount?: number }) {
  if (!org) return null;
  const kind = orgKindMeta[org.kind] ?? { label: "官方账号", icon: "" };
  const KindIcon = ORG_KIND_ART[kind.icon] ?? IconGlobe;
  const noticeCount = org.announcements?.length ?? 0;
  return (
    <header className="lm-col" style={{ gap: 12 }}>
      <Cover cover={org.cover} ratio="16-9" artSize={56} rounded />
      <div className="lm-row" style={{ gap: 12, alignItems: "center" }}>
        {/* 机构头像位：用类型图形承托（Organization 无头像字段，不伪造图片） */}
        <span
          className="lm-avatar"
          aria-hidden
          style={{
            width: 56,
            height: 56,
            borderRadius: 999,
            background: "var(--lemo-surface-soft)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flex: "none",
            color: "var(--lemo-text)",
          }}
        >
          <KindIcon size={26} strokeWidth={1.8} />
        </span>
        <div className="lm-col" style={{ gap: 4, minWidth: 0, flex: 1 }}>
          <h1 style={{ fontSize: 21, fontWeight: 800 }} className="lm-ellipsis-1">
            {org.name}
          </h1>
          <span className="lm-meta lm-row" style={{ gap: 6 }}>
            <KindIcon size={13} strokeWidth={1.8} />
            {kind.label}
            {postCount !== undefined || noticeCount > 0 ? (
              <span aria-hidden>·</span>
            ) : null}
            {postCount !== undefined ? <span>{postCount} 条动态</span> : null}
            {noticeCount > 0 ? <span>{noticeCount} 条公告</span> : null}
          </span>
        </div>
        <span style={{ flex: "none" }}>{org.verified ? <VerifyBadge kind={org.kind} /> : <UnverifiedBadge />}</span>
      </div>
      <p className="lm-muted" style={{ fontSize: 14, lineHeight: 1.7 }}>{org.intro}</p>
      {/* 认证解释：点开才展开，不占首屏；认证是身份核验，不是质量担保（规范 §05.3） */}
      <details className="lm-meta" style={{ background: "var(--lemo-surface-soft)", borderRadius: 12, padding: "8px 12px" }}>
        <summary style={{ cursor: "pointer", minHeight: 32, display: "flex", alignItems: "center", gap: 6 }}>
          认证说明与来源
        </summary>
        <p style={{ margin: "6px 0 0", lineHeight: 1.7 }}>
          {org.verified
            ? "该机构已通过人工身份核验（营业执照/品牌授权等资料由运营审核）。认证只代表身份真实，不构成对商品或服务的质量担保，站内不提供交易担保。"
            : "该机构尚未通过身份核验，资料由账号自行填写；涉及交易请自行核实来源。"}
        </p>
      </details>
    </header>
  );
}
