/**
 * 官方分区组织卡片（规范 §05.3）
 * - 认证身份明确展示；未认证组织显示"认证审核中"
 * - 官方身份 ≠ 质量担保（详情页另有免责声明）
 */
import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { IconMegaphone } from "@/components/ui/Icons";
import { UnverifiedBadge, VerifyBadge } from "@/components/ui/Badges";
import type { Organization } from "@/lib/types";

export default function OfficialOrgCard({ org }: { org: Organization }) {
  if (!org) return null;
  const latest = org.announcements?.[0];
  return (
    <Link href={`/official/${org.slug}`} className="lm-card" aria-label={`进入 ${org.name} 官方主页`}>
      <Cover cover={org.cover} height={96} emojiSize={36} />
      <div className="lm-card__body lm-col" style={{ gap: 6 }}>
        <div className="lm-row--between">
          <span className="lm-card__title lm-ellipsis-1">{org.name}</span>
          {org.verified ? <VerifyBadge kind={org.kind} /> : <UnverifiedBadge />}
        </div>
        <div className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>
          {org.intro}
        </div>
        {latest ? (
          <div className="lm-meta lm-ellipsis-1">
            <IconMegaphone size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            {latest.title} · {latest.date}
          </div>
        ) : null}
      </div>
    </Link>
  );
}
