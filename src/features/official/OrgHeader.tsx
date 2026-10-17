/**
 * 官方账号主页头部（规范 §05.3 / §08.2）
 * - 认证类型按实际身份标识（厂商/店铺/工作室/活动机构）
 * - 未认证组织显示"认证审核中"
 * - 必须展示免责说明：认证=身份核验，非质量担保
 */
import Cover from "@/components/ui/Cover";
import { UnverifiedBadge, VerifyBadge } from "@/components/ui/Badges";
import { orgKindMeta } from "@/lib/config";
import type { Organization } from "@/lib/types";

export default function OrgHeader({ org }: { org: Organization }) {
  if (!org) return null;
  const kind = orgKindMeta[org.kind] ?? { label: "官方账号", icon: "🏢" };
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <Cover cover={org.cover} ratio="16-9" emojiSize={56} rounded />
      <div className="lm-row--between">
        <div className="lm-col" style={{ gap: 4, minWidth: 0 }}>
          <h1 style={{ fontSize: 21, fontWeight: 800 }} className="lm-ellipsis-1">{org.name}</h1>
          <span className="lm-meta">{kind.icon} {kind.label}</span>
        </div>
        {org.verified ? <VerifyBadge kind={org.kind} /> : <UnverifiedBadge />}
      </div>
      <p className="lm-muted" style={{ fontSize: 14, lineHeight: 1.7 }}>{org.intro}</p>
      <p className="lm-meta" style={{ padding: "8px 12px", background: "var(--lemo-surface-soft)", borderRadius: 12 }}>
        ⓘ 官方认证仅表示身份经人工核验，不构成对商品或服务质量的担保；站内不提供交易与担保功能。
      </p>
    </div>
  );
}
